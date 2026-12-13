export type DemoOverlayColumnMetadata = {
  table_name: string
  column_name: string
  column_default: string | null
  is_generated: string
  ordinal_position: number
}

export type DemoOverlayPrimaryKeyMetadata = {
  table_name: string
  column_name: string
  column_type: string
}

export function quotePostgresIdentifier(value: string) {
  return `"${value.replaceAll('"', '""')}"`
}

export function buildTableOverlayStatements(
  schemaName: string,
  overlaySchema: string,
  primaryKey: DemoOverlayPrimaryKeyMetadata,
  columns: DemoOverlayColumnMetadata[],
) {
  const table = quotePostgresIdentifier(primaryKey.table_name)
  const pk = quotePostgresIdentifier(primaryKey.column_name)
  const sessionTable = `${quotePostgresIdentifier(schemaName)}.${table}`
  const overlayTable = `${quotePostgresIdentifier(overlaySchema)}.${table}`
  const deletedTableName = `${primaryKey.table_name}__deleted`
  const deletedTable = `${quotePostgresIdentifier(overlaySchema)}.${quotePostgresIdentifier(deletedTableName)}`
  const functionName = `${quotePostgresIdentifier(schemaName)}.${quotePostgresIdentifier(`write_${primaryKey.table_name}`)}`
  const triggerName = quotePostgresIdentifier(`write_${primaryKey.table_name}`)
  const allColumns = columns.map((column) => quotePostgresIdentifier(column.column_name))
  // react-doctor-disable-next-line react-doctor/js-combine-iterations -- Per-table schema metadata is a tiny bounded list and the named intermediate is reused by multiple DDL fragments for clarity.
  const writableColumns = columns.filter((column) => column.is_generated !== 'ALWAYS')
  const writableNames = writableColumns.map((column) => quotePostgresIdentifier(column.column_name))
  const newValues = writableColumns.map((column) => `NEW.${quotePostgresIdentifier(column.column_name)}`)
  // react-doctor-disable-next-line react-doctor/js-combine-iterations -- Per-table schema metadata is a tiny bounded list; keeping the filter/map mirrors the generated SQL operation directly.
  const updateColumns = writableColumns
    .filter((column) => column.column_name !== primaryKey.column_name)
    .map((column) => `${quotePostgresIdentifier(column.column_name)} = EXCLUDED.${quotePostgresIdentifier(column.column_name)}`)
  const conflictAction = updateColumns.length > 0 ? `DO UPDATE SET ${updateColumns.join(', ')}` : 'DO NOTHING'
  // react-doctor-disable-next-line react-doctor/js-combine-iterations -- Per-table schema metadata is a tiny bounded list; keeping the filter/map mirrors the generated ALTER VIEW statements directly.
  const viewDefaults = columns
    .filter((column) => column.column_default && column.is_generated !== 'ALWAYS')
    .map((column) => `ALTER VIEW ${sessionTable} ALTER COLUMN ${quotePostgresIdentifier(column.column_name)} SET DEFAULT ${column.column_default}`)

  // Prisma sends raw executions as PostgreSQL prepared statements. Each array
  // entry must remain one top-level command; combining these commands causes
  // PostgreSQL error 42601 before a demo visitor can finish signing in.
  return [
    `CREATE TABLE ${overlayTable} (LIKE public.${table} INCLUDING DEFAULTS INCLUDING GENERATED INCLUDING IDENTITY)`,
    `ALTER TABLE ${overlayTable} ADD PRIMARY KEY (${pk})`,
    `CREATE TABLE ${deletedTable} (${pk} ${primaryKey.column_type} PRIMARY KEY)`,
    `CREATE VIEW ${sessionTable} AS
      SELECT ${allColumns.map((column) => `base.${column}`).join(', ')}
      FROM public.${table} AS base
      WHERE NOT EXISTS (SELECT 1 FROM ${overlayTable} AS overlay WHERE overlay.${pk} = base.${pk})
        AND NOT EXISTS (SELECT 1 FROM ${deletedTable} AS deleted WHERE deleted.${pk} = base.${pk})
      UNION ALL
      SELECT ${allColumns.map((column) => `overlay.${column}`).join(', ')} FROM ${overlayTable} AS overlay`,
    ...viewDefaults,
    `CREATE FUNCTION ${functionName}() RETURNS trigger LANGUAGE plpgsql AS $demo$
    BEGIN
      IF TG_OP = 'DELETE' THEN
        DELETE FROM ${overlayTable} WHERE ${pk} = OLD.${pk};
        INSERT INTO ${deletedTable} (${pk}) VALUES (OLD.${pk}) ON CONFLICT (${pk}) DO NOTHING;
        RETURN OLD;
      END IF;

      IF TG_OP = 'UPDATE' AND OLD.${pk} IS DISTINCT FROM NEW.${pk} THEN
        DELETE FROM ${overlayTable} WHERE ${pk} = OLD.${pk};
        INSERT INTO ${deletedTable} (${pk}) VALUES (OLD.${pk}) ON CONFLICT (${pk}) DO NOTHING;
      END IF;

      INSERT INTO ${overlayTable} (${writableNames.join(', ')})
      VALUES (${newValues.join(', ')})
      ON CONFLICT (${pk}) ${conflictAction};
      DELETE FROM ${deletedTable} WHERE ${pk} = NEW.${pk};
      RETURN NEW;
    END;
    $demo$`,
    `CREATE TRIGGER ${triggerName}
      INSTEAD OF INSERT OR UPDATE OR DELETE ON ${sessionTable}
      FOR EACH ROW EXECUTE FUNCTION ${functionName}()`,
  ]
}
