-- StockIMS is permanently the complete IT inventory application.
-- Remove the legacy mode-switching configuration record from existing installs.
DELETE FROM "integrations" WHERE "name" = 'product_settings';
