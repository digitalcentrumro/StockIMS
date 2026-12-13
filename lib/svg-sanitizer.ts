import sanitizeHtml from 'sanitize-html'

const ALLOWED_SVG_TAGS = [
  'svg',
  'g',
  'path',
  'circle',
  'rect',
  'line',
  'polyline',
  'polygon',
  'ellipse',
  'title',
  'desc',
  'defs',
  'clipPath',
  'mask',
  'use',
]

const ALLOWED_SVG_ATTRIBUTES = [
  'aria-hidden',
  'aria-label',
  'clip-path',
  'cx',
  'cy',
  'd',
  'fill',
  'fill-rule',
  'height',
  'id',
  'mask',
  'opacity',
  'points',
  'r',
  'role',
  'rx',
  'ry',
  'stroke',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-width',
  'transform',
  'viewBox',
  'width',
  'x',
  'x1',
  'x2',
  'y',
  'y1',
  'y2',
]

function hasUnsafeSvgReference(value: string) {
  const lower = value.toLowerCase()
  return lower.includes('javascript:') || lower.includes('data:') || lower.includes('http:') || lower.includes('https:')
}

export function sanitizeCategorySvg(rawSvg: string | null | undefined) {
  const source = (rawSvg || '').trim()
  if (!source) return null
  if (!/^<svg[\s>]/i.test(source)) {
    throw new Error('Custom icon must be an SVG element.')
  }

  const sanitized = sanitizeHtml(source, {
    allowedTags: ALLOWED_SVG_TAGS,
    allowedAttributes: {
      '*': ALLOWED_SVG_ATTRIBUTES,
    },
    allowedSchemes: [],
    parser: {
      lowerCaseAttributeNames: false,
    },
    transformTags: {
      '*': (tagName, attribs) => {
        const safeAttribs = Object.fromEntries(
          Object.entries(attribs).filter(([name, value]) => {
            const normalizedName = name.toLowerCase()
            if (normalizedName.startsWith('on')) return false
            if (normalizedName === 'style') return false
            if (normalizedName === 'href' || normalizedName === 'xlink:href') return false
            if (typeof value === 'string' && hasUnsafeSvgReference(value)) return false
            return true
          }),
        )
        return { tagName, attribs: safeAttribs }
      },
    },
  }).trim()

  if (!/^<svg[\s>]/i.test(sanitized)) {
    throw new Error('Custom SVG icon could not be sanitized safely.')
  }

  return sanitized
}
