export type CaptureShipStatus = 'Enviado' | 'Problema' | 'Devolución' | 'Entregado';
export type CaptureTransport = 'Interrapidisimo' | 'Coordinadora' | 'Envia' | 'TCC' | '';

export type CaptureProduct = {
  code: string;
  nameHint: string;
  color: string;
  size: string;
  pairs: number;
  salePrice: number;
  costPrice: number;
};

export type CaptureParseResult = {
  firstName: string;
  lastName: string;
  phone: string;
  city: string;
  department: string;
  guideNumber: string;
  orderNumber: string;
  transport: CaptureTransport;
  shipStatus: CaptureShipStatus;
  orderDate: string;
  salePrice: number;
  shippingPrice: number;
  costPrice: number;
  products: CaptureProduct[];
  rawHints: string[];
};

const TRANSPORTS: CaptureTransport[] = ['Interrapidisimo', 'Coordinadora', 'Envia', 'TCC'];

export function normalizeCaptureText(value: string) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** María Sandoval | María Juana Sandoval | María Juana Sandoval Vergel */
export function splitPersonName(fullName: string) {
  const parts = String(fullName || '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  if (!parts.length) return { firstName: '', lastName: '' };
  if (parts.length === 1) return { firstName: parts[0], lastName: '' };
  if (parts.length === 2) return { firstName: parts[0], lastName: parts[1] };
  if (parts.length === 3) return { firstName: `${parts[0]} ${parts[1]}`, lastName: parts[2] };
  return {
    firstName: `${parts[0]} ${parts[1]}`,
    lastName: parts.slice(2).join(' '),
  };
}

const ADDRESS_START_RE =
  /^(?:cra|carrera|calle|cl\.?|av\.?|avenida|condominio|barrio|casa|via|vereda|manzana|mz\.?|torre|apto|apartamento|transversal|diagonal|km\.?|reclama|pto\/|urbanizacion|conjunto)/i;

function looksLikeAddressBlob(value: string) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  if (!text) return true;
  if (ADDRESS_START_RE.test(text)) return true;
  if (/\d/.test(text)) return true;
  if (/\b(?:casa|via|barrio|condominio|calle|carrera)\b/i.test(text)) return true;
  return false;
}

function cleanPersonNameCandidate(value: string) {
  return String(value || '')
    .replace(/\s+Orden\s*#?\s*\d+.*$/i, '')
    .replace(/[“”"«»]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isPersonNameLine(value: string) {
  const text = cleanPersonNameCandidate(value);
  if (!text) return false;
  if (looksLikeAddressBlob(text)) return false;
  if (/^(?:orden|telf|tel\.|final_order|tienda|estatus|descripci|calzado|talla|color|subtotal|total)/i.test(text)) {
    return false;
  }
  if (!/^[A-ZÁÉÍÓÚÑÜa-záéíóúñü]+(?:\s+[A-ZÁÉÍÓÚÑÜa-záéíóúñü]+){1,5}$/.test(text)) return false;
  const parts = text.split(/\s+/);
  return parts.length >= 2 && parts.length <= 6;
}

/**
 * El nombre grande debajo de ORDEN PARA.
 * OCR a veces no lee la etiqueta; entonces toma la primera línea tipo nombre.
 * La dirección (Condominio, Calle…) nunca entra aquí.
 */
export function extractOrderPersonName(raw: string) {
  const text = String(raw || '').replace(/\r/g, '\n');
  const stop =
    String.raw`Cra|Carrera|Calle|Cl\.?|Av\.?|Avenida|Condominio|Barrio|Casa\s+\d|Via\b|Vereda|Manzana|Mz\.?|Torre|Apto|Apartamento|Transversal|Diagonal|Km\.?|RECLAMA|PTO\/|Urbanizaci[oó]n|Conjunto|Telf|Tel\.|FINAL_ORDER|Tienda|Orden\s*#|#`;

  // 1) Misma línea: ORDEN PARA: María Juana Sandoval
  const sameLine = text.match(
    new RegExp(
      String.raw`ORDEN\s*PARA\s*:?\s*([A-ZÁÉÍÓÚÑÜa-záéíóúñü][A-ZÁÉÍÓÚÑÜa-záéíóúñü ]{1,78}?)(?=\s*(?:\n|$)|(?:\s+(?:${stop})))`,
      'i',
    ),
  );
  if (sameLine?.[1]) {
    const name = cleanPersonNameCandidate(sameLine[1]);
    if (isPersonNameLine(name)) return name;
  }

  const lines = text.split(/\n/).map((line) => line.trim()).filter(Boolean);

  // 2) Línea siguiente a ORDEN PARA (formato Dropi real: etiqueta arriba, nombre grande abajo)
  const labelIdx = lines.findIndex((line) => /ORDEN\s*PARA\s*:?/i.test(line));
  if (labelIdx >= 0) {
    const onLabel = cleanPersonNameCandidate(lines[labelIdx].replace(/ORDEN\s*PARA\s*:?\s*/i, ''));
    if (isPersonNameLine(onLabel)) return onLabel;
    for (let i = labelIdx + 1; i < Math.min(lines.length, labelIdx + 5); i += 1) {
      const line = cleanPersonNameCandidate(lines[i]);
      if (looksLikeAddressBlob(line)) break;
      if (/^(?:Telf|Tel\.|FINAL_ORDER|Tienda|Orden)/i.test(line)) break;
      if (isPersonNameLine(line)) return line;
    }
  }

  // 3) OCR sin etiqueta: "CARLOS BOHORQUEZ … Orden 4981…" luego condominio/calle
  const flatHit = text.replace(/\n+/g, ' ').match(
    new RegExp(
      String.raw`(?:ORDEN\s*PARA\s*:?\s*)?([A-ZÁÉÍÓÚÑÜ][A-ZÁÉÍÓÚÑÜa-záéíóúñü]+(?:\s+[A-ZÁÉÍÓÚÑÜ][A-ZÁÉÍÓÚÑÜa-záéíóúñü]+){1,5})\s+(?:${stop}|Orden\b)`,
      'i',
    ),
  );
  if (flatHit?.[1]) {
    const name = cleanPersonNameCandidate(flatHit[1]);
    if (isPersonNameLine(name)) return name;
  }

  // 4) Primera línea útil del documento (nombre grande al tope)
  for (let i = 0; i < Math.min(lines.length, 6); i += 1) {
    const line = cleanPersonNameCandidate(lines[i]);
    if (isPersonNameLine(line)) return line;
    if (looksLikeAddressBlob(line)) break;
  }

  return '';
}

export function parseMoneyCapture(value: string) {
  const text = String(value || '');
  const compact = text.replace(/[^\d.,]/g, '');
  if (!compact) return 0;
  if (/^\d{1,3}(\.\d{3})+$/.test(compact)) {
    return Number(compact.replace(/\./g, '')) || 0;
  }
  if (/^\d{1,3}(,\d{3})+$/.test(compact)) {
    return Number(compact.replace(/,/g, '')) || 0;
  }
  if (compact.includes(',') && compact.includes('.')) {
    const lastComma = compact.lastIndexOf(',');
    const lastDot = compact.lastIndexOf('.');
    if (lastComma > lastDot) {
      return Number(compact.replace(/\./g, '').replace(',', '.')) || 0;
    }
    return Number(compact.replace(/,/g, '')) || 0;
  }
  return Number(compact.replace(/[^\d]/g, '')) || 0;
}

export function mapCaptureShipStatus(raw: string): CaptureShipStatus {
  const text = normalizeCaptureText(raw);
  if (!text) return 'Enviado';
  if (/\bdevoluc/.test(text)) return 'Devolución';
  if (/\bentregad[oa]\b/.test(text)) return 'Entregado';
  if (
    /intento\s+de\s+entrega|afectad|problema|novedad|retras|demor|fallid|rechaz/
      .test(text)
  ) {
    return 'Problema';
  }
  if (
    /procesamiento|guia\s+generada|generada|preparado|transportadora|terminal|origen|transporte|bodega|transito|en\s+ruta|despach/
      .test(text)
  ) {
    return 'Enviado';
  }
  return 'Enviado';
}

export function mapCaptureTransport(raw: string): CaptureTransport {
  const text = normalizeCaptureText(raw).replace(/[^a-z0-9]/g, '');
  if (!text) return '';
  if (text.includes('interrapid')) return 'Interrapidisimo';
  if (text.includes('coordinadora')) return 'Coordinadora';
  if (text.includes('envia')) return 'Envia';
  if (text.includes('tcc')) return 'TCC';
  const hit = TRANSPORTS.find((item) => normalizeCaptureText(item).replace(/[^a-z0-9]/g, '') === text);
  return hit || '';
}

function captureAfterLabel(text: string, labels: RegExp) {
  const match = text.match(labels);
  return match?.[1]?.replace(/\s+/g, ' ').trim() || '';
}

export function parseOrderDate(raw: string) {
  const text = String(raw || '').trim();
  const m = text.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
  if (!m) return '';
  const day = m[1].padStart(2, '0');
  const month = m[2].padStart(2, '0');
  let year = m[3];
  if (year.length === 2) year = `20${year}`;
  return `${year}-${month}-${day}`;
}

function parseCityDepartment(blob: string) {
  const text = String(blob || '').replace(/\s+/g, ' ').trim();
  const dash = text.match(/([A-ZÁÉÍÓÚÑÜa-záéíóúñü .']+?)\s*[-–—]\s*([A-ZÁÉÍÓÚÑÜa-záéíóúñü .']+)/);
  if (dash) {
    return {
      city: dash[1].replace(/,\s*$/, '').trim(),
      department: dash[2].trim(),
    };
  }
  return { city: '', department: '' };
}

function cleanProductLabel(value: string) {
  return String(value || '')
    .replace(/^\d{4,}\s*[-–—:]?\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Aliases captura → código de inventario (VIVES, LINNER, AIR-FLEX), tolerante a OCR. */
const MODEL_ALIAS_RULES: Array<{ re: RegExp; code: string }> = [
  { re: /\b(?:flex[\s_-]*air|air[\s_-]*flex|flair|lair|elex[\s_-]*air|flexair)\b/i, code: 'AIR-FLEX' },
  { re: /\b(?:linner|l[i1]nner|inner|inmcr|liner)\b/i, code: 'LINNER' },
  { re: /calz?ad[oa]\s+(?:linner|inner|inmcr|liner)\b/i, code: 'LINNER' },
  { re: /\bvives\b/i, code: 'VIVES' },
  { re: /calz?ad[oa]\s+v(?:ives|es|wes)\b/i, code: 'VIVES' },
];

/** IDs Dropi frecuentes de Evalook → modelo de inventario (cuando el OCR rompe el nombre). */
const DROPI_ID_TO_MODEL: Record<string, string> = {
  '2328588': 'VIVES',
  '2288874': 'LINNER',
  '2288891': 'AIR-FLEX',
};

const MODEL_LABEL_RE =
  /(?:CALZ?AD[OA]\s+)?(?:VIVES|VES|LINNER|INNER|INMCR|LINER|FLEX[\s_-]*AIR|AIR[\s_-]*FLEX|FLAIR|LAIR|ELEX[\s_-]*AIR)/i;

/** CALZADO VIVES → VIVES | FLEX-AIR → AIR-FLEX | CALZADO LINNER → LINNER */
export function canonicalizeCaptureModel(label: string) {
  const cleaned = cleanProductLabel(label);
  if (!cleaned) return '';
  const norm = normalizeCaptureText(cleaned);
  for (const rule of MODEL_ALIAS_RULES) {
    if (rule.re.test(norm) || rule.re.test(cleaned)) return rule.code;
  }
  return cleaned.replace(/^calz?ado\s+/i, '').trim() || cleaned;
}

/** Corrige ruido típico del OCR en capturas Dropi. */
export function repairOcrNoise(text: string) {
  return String(text || '')
    .replace(/Co[l1I]on/gi, 'COLOR')
    .replace(/CotoR/gi, 'COLOR')
    .replace(/COL0R/gi, 'COLOR')
    .replace(/COLOR(?=[A-ZÁÉÍÓÚÑa-záéíóúñü])/g, 'COLOR:')
    .replace(/TALLA(?=[0-9OIlJZABS])/gi, 'TALLA:')
    .replace(/TALLA\s*[;,.]\s*/gi, 'TALLA:')
    .replace(/COLOR\s*[;,.]\s*/gi, 'COLOR:')
    .replace(/\bT000\b/gi, 'TODO')
    .replace(/\bT00D0\b/gi, 'TODO')
    .replace(/\bTOD0\b/gi, 'TODO')
    .replace(/\bT0D0\b/gi, 'TODO')
    .replace(/\b1ODO\b/gi, 'TODO')
    .replace(/\bIODO\b/gi, 'TODO')
    .replace(/\bNEGR0\b/gi, 'NEGRO')
    .replace(/\bBLANC0\b/gi, 'BLANCO')
    .replace(/\bAZU[L1]\b/gi, 'AZUL')
    .replace(/\bNARANJ[A0]\b/gi, 'NARANJA')
    .replace(/\bM\.?EL\b/gi, 'MIEL')
    .replace(/\bouva\b/gi, 'oliva')
    .replace(/\bvenpe\b/gi, 'verde');
}

/** Partes de color: "AZUL X BLANCO" → ["azul","blanco"]; "TODO NEGRO" → ["negro"] */
export function colorSides(color: string) {
  const base = normalizeCaptureText(repairOcrNoise(color))
    .replace(/\btodo\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!base) return [] as string[];
  return base
    .split(/\s*[x×+/]\s*|\s+por\s+/i)
    .map((side) => side.trim())
    .filter((side) => side && side !== 'x');
}

function compactColorKey(color: string) {
  return colorSides(color).join('').replace(/[^a-z0-9]/g, '');
}

function levenshtein(a: string, b: string) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let prev = i - 1;
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cur = row[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + cost);
      prev = cur;
    }
  }
  return row[b.length];
}

/** Coincide color tal cual, al revés, o con OCR aproximado. */
export function colorsMatchCapture(a: string, b: string) {
  const sa = colorSides(a).sort();
  const sb = colorSides(b).sort();
  if (!sa.length || !sb.length) return false;
  if (sa.join('|') === sb.join('|')) return true;
  const fa = sa.join(' ');
  const fb = sb.join(' ');
  if (fa === fb) return true;
  if (fa.includes(fb) || fb.includes(fa)) return true;
  const ca = compactColorKey(a);
  const cb = compactColorKey(b);
  if (!ca || !cb) return false;
  if (ca === cb || ca.includes(cb) || cb.includes(ca)) return true;
  const maxLen = Math.max(ca.length, cb.length);
  if (maxLen >= 6 && levenshtein(ca, cb) / maxLen <= 0.34) return true;
  return false;
}

type CaptureRefLike = {
  id: string;
  code: string;
  name: string;
  color: string;
};

/**
 * Une producto OCR con inventario: alias de modelo + color en ambos sentidos.
 * Si hay color en la captura y ninguno coincide, no fuerza un match incorrecto.
 */
export function matchCaptureCatalogReference(
  references: CaptureRefLike[],
  code: string,
  color: string,
  nameHint = '',
) {
  const canon = canonicalizeCaptureModel(code || nameHint);
  const canonKey = normalizeCaptureText(canon);
  const codeKey = normalizeCaptureText(code);
  const hintKey = normalizeCaptureText(nameHint || code);
  if (!canonKey && !codeKey && !hintKey) return null;

  const tokens = Array.from(new Set(
    `${hintKey} ${codeKey} ${canonKey}`
      .split(/[\s/_-]+/)
      .map((part) => part.trim())
      .filter((part) => part.length > 2 && part !== 'calzado' && part !== 'flex' && part !== 'air'),
  ));

  const candidates = references.filter((item) => {
    const ic = normalizeCaptureText(item.code);
    const iname = normalizeCaptureText(item.name);
    const itemCanon = normalizeCaptureText(canonicalizeCaptureModel(item.code || item.name));
    if (canonKey && (ic === canonKey || iname === canonKey || itemCanon === canonKey)) return true;
    if (codeKey && (ic === codeKey || iname === codeKey || itemCanon === codeKey)) return true;
    if (hintKey && (ic === hintKey || iname === hintKey)) return true;
    return tokens.some((token) => (
      ic === token
      || iname === token
      || itemCanon === token
      || ic.includes(token)
      || iname.includes(token)
      || token.includes(ic)
    ));
  });
  if (!candidates.length) return null;

  const colorKey = String(color || '').trim();
  if (!colorKey) return candidates[0];

  const exact = candidates.find((item) => colorsMatchCapture(item.color, colorKey));
  if (exact) return exact;

  // Fuzzy: elige el color de catálogo más cercano al OCR
  let best: CaptureRefLike | null = null;
  let bestScore = 0;
  const needle = compactColorKey(colorKey);
  for (const item of candidates) {
    const hay = compactColorKey(item.color);
    if (!hay || !needle) continue;
    const maxLen = Math.max(hay.length, needle.length);
    const score = 1 - levenshtein(hay, needle) / maxLen;
    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }
  return bestScore >= 0.55 ? best : null;
}

function cleanColorValue(value: string) {
  return repairOcrNoise(value)
    .replace(/\s+/g, ' ')
    .replace(/\s*\$\s*.*$/, '')
    .replace(/\s+(?:Cant|Total|Subtotal|ID|Fulfil|Fulfill)\b.*$/i, '')
    .trim();
}

const COLOR_KEYWORDS = [
  'verde oliva',
  'todo negro',
  'gris claro',
  'azul x blanco',
  'blanco x azul',
  'miel x azul',
  'azul x miel',
  'negro x naranja',
  'naranja x negro',
  'negro x gris',
  'gris x negro',
  'verde',
  'oliva',
  'negro',
  'blanco',
  'azul',
  'miel',
  'naranja',
  'arena',
  'gris',
  'claro',
];

/** Talla tolerante a OCR: TALLAJ7→37, TALLAZO→40, TALLA:4"→41 */
export function extractOcrSize(blob: string) {
  const text = repairOcrNoise(blob);
  const clean = text.match(/TALLA\s*:?\s*([34][0-9])/i);
  if (clean) return clean[1];
  const quoted = text.match(/TALLA\s*:?\s*([34])[1Il|"'`´]/i);
  if (quoted) return `${quoted[1]}1`;
  const messy = text.match(/TALLA\s*:?\s*([0-9OIlJZABS"']{1,2})/i);
  if (!messy) return '';
  const mapped = messy[1]
    .toUpperCase()
    .replace(/O/g, '0')
    .replace(/[IL|"'`´]/g, '1')
    .replace(/Z/g, '4')
    .replace(/A/g, '4')
    .replace(/J/g, '3')
    .replace(/B/g, '8')
    .replace(/S/g, '5');
  if (/^[34][0-9]$/.test(mapped)) return mapped;
  return '';
}

/** Color tolerante a OCR: COLORAZUL, CotoR:T000 NEGRO, Co1on… */
export function extractOcrColor(blob: string) {
  const text = repairOcrNoise(blob);
  const labeled = text.match(
    /COLOR\s*:?\s*([A-ZÁÉÍÓÚÑÜ0-9][A-ZÁÉÍÓÚÑÜa-záéíóúñü0-9 X×._-]{1,48})/i,
  );
  if (labeled?.[1]) {
    const cleaned = cleanColorValue(labeled[1]);
    if (cleaned.length >= 3) return cleaned;
  }

  const norm = normalizeCaptureText(text);
  for (const word of COLOR_KEYWORDS) {
    if (norm.includes(word)) {
      if (word.includes('x') || word.includes(' ')) return word.toUpperCase();
    }
  }
  const found: string[] = [];
  for (const word of ['todo', 'verde', 'oliva', 'negro', 'blanco', 'azul', 'miel', 'naranja', 'arena', 'gris', 'claro']) {
    if (new RegExp(`\\b${word}\\b`, 'i').test(norm)) found.push(word.toUpperCase());
  }
  if (found.includes('VERDE') && found.includes('OLIVA')) return 'VERDE OLIVA';
  if (found.includes('TODO') && found.includes('NEGRO')) return 'TODO NEGRO';
  if (found.includes('AZUL') && found.includes('BLANCO')) return 'AZUL X BLANCO';
  if (found.includes('MIEL') && found.includes('AZUL')) return 'MIEL X AZUL';
  if (found.includes('NEGRO') && found.includes('NARANJA')) return 'NEGRO X NARANJA';
  if (found.includes('NEGRO') && found.includes('GRIS')) return 'NEGRO X GRIS';
  if (found.includes('GRIS') && found.includes('CLARO')) return 'GRIS CLARO';
  if (found.includes('NEGRO')) return 'NEGRO';
  if (found.includes('ARENA')) return 'ARENA';
  return '';
}

function pushProduct(
  products: CaptureProduct[],
  label: string,
  size: string,
  color: string,
) {
  const nameHint = cleanProductLabel(label);
  if (!nameHint || !size) return;
  if (/^(id|descripcion|precio|cant|total|calzado)$/i.test(nameHint)) return;
  const cleanedColor = cleanColorValue(color);
  const code = canonicalizeCaptureModel(nameHint);
  if (!code) return;
  products.push({
    code,
    nameHint,
    color: cleanedColor,
    size: String(size).trim(),
    pairs: 1,
    salePrice: 0,
    costPrice: 0,
  });
}

export function parseProducts(text: string): CaptureProduct[] {
  const products: CaptureProduct[] = [];
  const normalized = repairOcrNoise(String(text || '').replace(/\r/g, '\n'));

  // Soporta | y / : "CALZADO VIVES / TALLA: 41 / COLOR: ARENA"
  const patterns = [
    /([A-ZÁÉÍÓÚÑÜ0-9][A-ZÁÉÍÓÚÑÜa-záéíóúñü0-9 ._-]{1,48}?)\s*[|\/]\s*TALLA\s*:\s*(\d{2})\s*[|\/]\s*COLOR\s*:\s*([^|\/\n$]+)/gi,
    /([A-ZÁÉÍÓÚÑÜ0-9][A-ZÁÉÍÓÚÑÜa-záéíóúñü0-9 ._-]{1,48}?)\s*[|\/]\s*COLOR\s*:\s*([^|\/\n$]+)\s*[|\/]\s*TALLA\s*:\s*(\d{2})/gi,
    // Misma línea sin separadores: "CALZADO VIVES TALLA: 37 COLOR: VERDE OLIVA"
    new RegExp(
      `(${MODEL_LABEL_RE.source}[A-ZÁÉÍÓÚÑÜa-záéíóúñü0-9 ._-]{0,24}?)\\s+TALLA\\s*:?\\s*(\\d{2})\\s+COLOR\\s*:?\\s*([^\\n$]+)`,
      'gi',
    ),
    new RegExp(
      `(${MODEL_LABEL_RE.source}[A-ZÁÉÍÓÚÑÜa-záéíóúñü0-9 ._-]{0,24}?)\\s+COLOR\\s*:?\\s*([^\\n$]+?)\\s+TALLA\\s*:?\\s*(\\d{2})`,
      'gi',
    ),
  ];

  for (const [index, lineRe] of patterns.entries()) {
    let match: RegExpExecArray | null;
    while ((match = lineRe.exec(normalized))) {
      if (index === 0 || index === 2) {
        pushProduct(products, match[1], match[2], match[3]);
      } else {
        pushProduct(products, match[1], match[3], match[2]);
      }
    }
  }

  function sizeFallback(codeHint: string, size: string) {
    if (size) return size;
    const code = canonicalizeCaptureModel(codeHint);
    const prev = [...products].reverse().find((item) => item.code === code && item.size);
    return prev?.size || '';
  }

  // Un bloque por cada aparición del modelo (varios pares = varias referencias)
  const modelFindRe = new RegExp(`(${MODEL_LABEL_RE.source})`, 'gi');
  const modelHits = [...normalized.matchAll(modelFindRe)];
  for (let i = 0; i < modelHits.length; i += 1) {
    const hit = modelHits[i];
    const start = hit.index ?? 0;
    const end = i + 1 < modelHits.length
      ? (modelHits[i + 1].index ?? normalized.length)
      : Math.min(normalized.length, start + 260);
    const windowText = normalized.slice(start, end);
    const color = extractOcrColor(windowText);
    const size = sizeFallback(hit[1], extractOcrSize(windowText));
    if (!size) continue;
    pushProduct(products, hit[1], size, color);
  }

  // Fallback por ID Dropi cuando el OCR destroza el nombre (ej. FLEX-AIR → ELENA)
  const idHits = [...normalized.matchAll(/\b(2328588|2288874|2288891)\b/g)];
  for (let i = 0; i < idHits.length; i += 1) {
    const hit = idHits[i];
    const model = DROPI_ID_TO_MODEL[hit[1]];
    if (!model) continue;
    const start = hit.index ?? 0;
    const end = i + 1 < idHits.length
      ? (idHits[i + 1].index ?? normalized.length)
      : Math.min(normalized.length, start + 220);
    const windowText = normalized.slice(start, end);
    const color = extractOcrColor(windowText);
    const size = sizeFallback(model, extractOcrSize(windowText));
    if (!size || !color) continue;
    pushProduct(products, model, size, color);
  }

  const seen = new Set<string>();
  return products.filter((item) => {
    const colorKey = item.color
      ? colorSides(item.color).sort().join('|')
      : `nocolor-${seen.size}`;
    const key = `${normalizeCaptureText(item.code)}|${colorKey}|${item.size}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function detectTransport(flat: string, labeled: string): CaptureTransport {
  return mapCaptureTransport(labeled) || mapCaptureTransport(flat);
}

function detectShipStatus(flat: string, labeled: string): CaptureShipStatus {
  const fromLabel = mapCaptureShipStatus(labeled);
  if (labeled && (/\bentregad|\bdevoluc|\bintento|\bproces|\bguia|\bprepar|\bterminal|\btrans/.test(normalizeCaptureText(labeled)))) {
    return fromLabel;
  }
  const text = normalizeCaptureText(flat);
  // Buscar cerca de "estatus" primero
  const near = text.match(/estatus\s*:?\s*([a-z0-9 ]{3,40})/);
  if (near?.[1]) return mapCaptureShipStatus(near[1]);
  if (/\bentregad[oa]\b/.test(text)) return 'Entregado';
  if (/\bdevoluc/.test(text)) return 'Devolución';
  if (/intento\s+de\s+entrega|afectad|problema\s+de\s+env/.test(text)) return 'Problema';
  return fromLabel || 'Enviado';
}

function detectOrderDate(flat: string, labeled: string) {
  const fromLabel = parseOrderDate(labeled);
  if (fromLabel) return fromLabel;
  const loose = flat.match(/Fecha[^0-9]{0,48}(\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4})/i);
  if (loose?.[1]) return parseOrderDate(loose[1]);
  // A veces el OCR pone la fecha cerca de Orden #
  const afterOrder = flat.match(/Orden\s*#[^0-9]{0,30}\d{4,20}[^0-9]{0,40}(\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4})/i);
  if (afterOrder?.[1]) return parseOrderDate(afterOrder[1]);
  return '';
}

export function parseOrderCaptureText(ocrText: string): CaptureParseResult {
  const raw = String(ocrText || '').replace(/\r/g, '\n');
  const flat = raw.replace(/\n+/g, ' ');
  const hints: string[] = [];

  const fullName = extractOrderPersonName(raw);
  const { firstName, lastName } = splitPersonName(fullName);
  if (fullName) hints.push(`nombre:${fullName}`);

  const phone = (
    captureAfterLabel(flat, /Telf\.?\s*:?\s*([0-9]{7,15})/i)
    || captureAfterLabel(flat, /Tel(?:e(?:fono|fono))?\.?\s*:?\s*([0-9]{7,15})/i)
    || (flat.match(/\b(3\d{9})\b/) || [])[1]
    || ''
  ).replace(/\D/g, '');

  const guideNumber = (
    captureAfterLabel(flat, /N[uú]mero\s+de\s+Gu[ií]a\s*:?\s*([0-9]{8,20})/i)
    || captureAfterLabel(flat, /Gu[ií]a\s*:?\s*([0-9]{8,20})/i)
    || ''
  );

  const orderNumber = (
    captureAfterLabel(flat, /Orden\s*#\s*:?\s*([0-9]{4,20})/i)
    || captureAfterLabel(flat, /Orden\s*n[uú]mero\s*:?\s*([0-9]{4,20})/i)
    || ''
  );

  const statusRaw = captureAfterLabel(
    flat,
    /Estatus\s*:?\s*([A-ZÁÉÍÓÚÑÜa-záéíóúñü0-9 ]{3,60}?)(?=\s+(?:N[uú]mero\s+de\s+Gu|Compa|Tipo\s+de\s+Env|ID|Descripci)|$)/i,
  ) || captureAfterLabel(flat, /Estatus\s*:?\s*([A-ZÁÉÍÓÚÑÜa-záéíóúñü ]{3,40})/i);

  const transportRaw = captureAfterLabel(
    flat,
    /Compa[nñ][ií]a\s+de\s+env[ií]o\s*:?\s*([A-ZÁÉÍÓÚÑÜa-záéíóúñü0-9 ]{3,40}?)(?=\s+(?:Tipo\s+de\s+Env|ID|Descripci|Estatus|Notas)|$)/i,
  ) || captureAfterLabel(flat, /Compa[nñ][ií]a\s+de\s+env[ií]o\s*:?\s*([A-ZÁÉÍÓÚÑÜa-záéíóúñü0-9 ]{3,40})/i);

  const dateRaw = captureAfterLabel(
    flat,
    /Fecha\s+de\s+la\s+Orden\s*:?\s*([0-9]{1,2}[\/\-.][0-9]{1,2}[\/\-.][0-9]{2,4})/i,
  );

  const salePrice = parseMoneyCapture(
    captureAfterLabel(flat, /Total\s+Orden\s*:?\s*\$?\s*([0-9][0-9.,]*)/i)
    || '',
  );

  const shippingPrice = parseMoneyCapture(
    captureAfterLabel(flat, /Costo\s+del\s+Env[ií]o\s*:?\s*\$?\s*([0-9][0-9.,]*)/i)
    || '',
  );

  let city = '';
  let department = '';
  const addressBlock = captureAfterLabel(
    flat,
    /ORDEN\s*PARA\s*:?\s*[A-ZÁÉÍÓÚÑÜa-záéíóúñü ]{3,80}?\s+(.+?)\s+Telf/i,
  );
  const fromAddress = parseCityDepartment(addressBlock);
  city = fromAddress.city;
  department = fromAddress.department;
  if (!city) {
    const cityLine = flat.match(/,\s*([A-ZÁÉÍÓÚÑÜ .']+?)\s*[-–—]\s*([A-ZÁÉÍÓÚÑÜ .']+?)(?=\s+Telf|\s+FINAL|\s+Tienda)/i);
    if (cityLine) {
      city = cityLine[1].trim();
      department = cityLine[2].trim();
    }
  }

  const products = parseProducts(raw);
  const pairMoney = [...raw.matchAll(/\$\s*([0-9][0-9.]*)\s+\$\s*([0-9][0-9.]*)/g)];
  const costPrice = pairMoney.reduce((sum, item) => {
    const a = parseMoneyCapture(item[1]);
    const b = parseMoneyCapture(item[2]);
    if (!a || !b) return sum;
    return sum + Math.min(a, b);
  }, 0);

  const transport = detectTransport(flat, transportRaw);
  const shipStatus = detectShipStatus(flat, statusRaw);
  const orderDate = detectOrderDate(flat, dateRaw);
  if (transport) hints.push(`transport:${transport}`);
  if (shipStatus) hints.push(`status:${shipStatus}`);
  if (orderDate) hints.push(`date:${orderDate}`);
  if (products.length) hints.push(`products:${products.length}`);

  return {
    firstName,
    lastName,
    phone,
    city,
    department,
    guideNumber,
    orderNumber,
    transport,
    shipStatus,
    orderDate,
    salePrice,
    shippingPrice,
    costPrice,
    products,
    rawHints: hints,
  };
}

/** Nombre grande debajo de ORDEN PARA + dirección condominio. */
export const SAMPLE_ORDER_CAPTURE_TEXT_NAME_ADDRESS = `
ORDEN PARA:
CARLOS BOHORQUEZ
CONDOMINIO LOS ALPES CASA 62 VIA AL CLUB DEL BOSQUE, SILVANIA - CUNDINAMARCA
Telf.: 3212027998
FINAL_ORDER
Tienda: WOOCOMERCE-CALZDO EVALOOK
Orden #: 98199302
Fecha de la Orden: 24/11/2026
Estatus: ENTREGADO
Número de Guía: 240066676054
Compañía de envío: INTERRAPIDISIMO
2328588 - CALZADO VIVES / TALLA: 39 / COLOR: VERDE OLIVA $ 100.000 $ 55.000 1 $ 100.000
2328588 - CALZADO VIVES / COLOR: GRIS CLARO / TALLA: 37 $ 100.000 $ 55.000 1 $ 100.000
Total Orden $ 200.000
Costo del Envío $ 31.250
`;

/** OCR típico sin etiqueta ORDEN PARA (solo el nombre grande al inicio). */
export const SAMPLE_ORDER_CAPTURE_TEXT_NAME_OCR_TOP = `
CARLOS BOHORQUEZ                                       Orden 498199302
CONDOMINIO LOS ALPES CASA 62 VIA AL CLUB DEL BOSQUE, SILVANIA - CUNDINAMARCA
Telf.: 3212027998
Estatus: ENTREGADO
Número de Guía: 240066676054
Compañía de envío: INTERRAPIDISIMO
2328588 - CALZADO VIVES TALLA:39 COLOR: VERDE OLIVA $ 100.000 $ 55.000 1 $ 100.000
Total Orden $ 200.000
`;

/** Texto de prueba basado en la captura LucidBot/Dropi de referencia. */
export const SAMPLE_ORDER_CAPTURE_TEXT = `
ORDEN PARA: José María Díaz Sáenz
Cra 7 # 24 B 35 La Selva, SINCELEJO - SUCRE
Telf.: 3122675759
FINAL_ORDER
Tienda: LUCIDBOT-LUCID BOT ARTICOS
Orden #: 98702054
Fecha de la Orden: 28/11/2026
Estatus: EN PROCESAMIENTO
Número de Guía: 240067014985
Compañía de envío: INTERRAPIDISIMO
Tipo de Envío: CON RECAUDO
ID Descripción Precio' Precio proveedor Cant Total
2288891 - FLEX-AIR | TALLA: 41 | COLOR: NEGRO X GRIS $ 100.000 $ 55.000 1 $ 100.000
2288891 - FLEX-AIR | COLOR: BLANCO X AZUL | TALLA: 41 $ 100.000 $ 55.000 1 $ 100.000
Subtotal $ 170.430
Costo del Envío $ 29.570
Total Orden $ 200.000
`;

/** Segunda captura real: formato con / y estado ENTREGADO */
export const SAMPLE_ORDER_CAPTURE_TEXT_VIVES = `
ORDEN PARA: JORGE ENRIQUE PABON GOMEZ
CARRERA 46B #80 SUR 65 PRADOS DE MONTE AZUL TORRE 3 APARTAMENTO 2417, SABANETA - ANTIOQUIA
Telf.: 3187883021
FINAL_ORDER
Tienda: WOOCOMERCE-CALZDO EVALOOK
Orden #: 97715234
Fecha de la Orden: 20/11/2026
Estatus: ENTREGADO
Número de Guía: 240066373290
Compañía de envío: INTERRAPIDISIMO
Tipo de Envío: CON RECAUDO
ID Descripción Precio Precio proveedor Cant Total
2328588 - CALZADO VIVES / TALLA: 41 / COLOR: ARENA $ 100.000 $ 55.000 1 $ 100.000
2328588 - CALZADO VIVES / COLOR: GRIS CLARO / TALLA: 41 $ 100.000 $ 55.000 1 $ 100.000
Subtotal $ 170.430
Costo del Envío $ 29.570
Total Orden $ 200.000
`;

/** Captura multilínea real: VIVES / LINNER / FLEX-AIR → AIR-FLEX + colores reversibles */
export const SAMPLE_ORDER_CAPTURE_TEXT_MULTILINE = `
ORDEN PARA: JAIME RUBIO
CALLE 6 #3-171 BARRIO CENTRO, FLORIDA - VALLE
Telf.: 3168270226
FINAL_ORDER
Tienda: WOOCOMERCE-CALZDO EVALOOK
Orden #: 98199558
Fecha de la Orden: 24/11/2026
Estatus: ENTREGADO
Número de Guía: 240066676045
Compañía de envío: INTERRAPIDISIMO
Tipo de Envío: CON RECAUDO
ID Descripción Precio Precio proveedor Cant Total
2328588 -
CALZADO VIVES
TALLA: 37
COLOR: VERDE OLIVA
$ 100.000 $ 55.000 1 $ 100.000
2328588 -
CALZADO VIVES
TALLA: 37
COLOR: TODO NEGRO
$ 100.000 $ 55.000 1 $ 100.000
2288874 -
CALZADO LINNER
COLOR:TODO NEGRO
TALLA:40
$ 100.000 $ 55.000 1 $ 100.000
2288874 -
CALZADO LINNER
TALLA:40
COLOR:AZUL X BLANCO
$ 100.000 $ 55.000 1 $ 100.000
2288891 -
FLEX-AIR
TALLA: 41
COLOR: MIEL X AZUL
$ 100.000 $ 55.000 1 $ 100.000
2288891 -
FLEX-AIR
TALLA: 41
COLOR: NEGRO X NARANJA
$ 100.000 $ 55.000 1 $ 100.000
Subtotal $ 170.430
Costo del Envío $ 29.570
Total Orden $ 200.000
`;

/** OCR real ruidoso (Tesseract) — debe recuperar 2 VIVES + 2 LINNER */
export const SAMPLE_ORDER_CAPTURE_TEXT_OCR_NOISY = `
JAIME RUBIO
CALLE 6 3.171 BARRO CENTRO, FLORA - VALE Fecha de la Orden: 24/11/2026
Telf.: 3168270226
Tipo de orden: FINAL_ORDER
Tienda WOOCOMERCE-CALZDO EVALOOK
Orden #: 98199558
Estatus: ENTREGADO
Número de Guía: 240066676045
Compañía de envío: INTERRAPIDISIMO
CALZADO VIVES
2320508 -  TALLAJ7 $ 100.000 $ 55.000 1 $100.000
Co1onvenpE ouva
CALZADO VIVES
2328588- -TALLA:37 $ 100.000 $ 55.000 1 $100.000
CotoR:T000 NEGRO
Costo del Emvo $ 29570
Total Orden $ 200.000

NELSON MURILLO MORENO
QUIBDO - CHOCO
Telf.: 3122251469
Número de Guía: 240067298102
Compañía de envío: INTERRAPIDISIMO
CALZADO LINNER
2208074 - COLOR:TODO NEGRO $ 100.000 $55.000 1 $ 100.000
TALLAZO
CALZADO LINNER
2288874- — TALLA:40 $ 100.000 $55.000 1 $ 100.000
COLORAZUL X BLANCO
Costo del Envio $ 31250
Total Orden $ 200.000

CALADO VES
2328588 - TALLA:37
COLOR VERDE OLIVA
CALZADO VIVES
TALLA:37
COLOR:1ODO NEGRO
CALADO INMCR
COLOR:TODO NEGRO
TALLA:40
CalADO INNER
TALLA:40
COLOR:AZUL X BLANCO
FLAIR
TALLA:4"
COLOR MIEL X AZUL
FLAIR
TALLA:41
COLOR NEGRO X NARANJA
`;
