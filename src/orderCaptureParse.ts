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

const COLOMBIA_DEPARTMENTS = [
  'amazonas', 'antioquia', 'arauca', 'atlantico', 'bolivar', 'boyaca', 'caldas', 'caqueta',
  'casanare', 'cauca', 'cesar', 'choco', 'cordoba', 'cundinamarca', 'guainia', 'guaviare',
  'huila', 'la guajira', 'guajira', 'magdalena', 'meta', 'narino', 'norte de santander',
  'putumayo', 'quindio', 'risaralda', 'san andres', 'santander', 'sucre', 'tolima',
  'valle del cauca', 'valle', 'vaupes', 'vichada',
];

const LOCATION_JUNK_RE =
  /\b(pares|talla|precio|subtotal|total|ref\.?|verde|negro|azul|miel|naranja|calzado|descripcion|cant|asesora|guia|orden|fecha|estatus|fabricacion|venta|envio|referencia|fulfiliment|subtotal)\b/i;

/** Quita fuga OCR de la columna derecha (Fecha de la Orden, etc.). */
function scrubLocationPart(value: string) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .replace(/\s+Fecha\s+de\s+la\s+Orden\b.*$/i, '')
    .replace(/\s+Fecha\b.*$/i, '')
    .replace(/\s+Estatus\b.*$/i, '')
    .replace(/\s+Telf?\b.*$/i, '')
    .replace(/\s+Orden\s*#.*$/i, '')
    .trim();
}

export function isPlausibleDepartment(department: string) {
  const n = normalizeCaptureText(department);
  if (!n || n.length < 3) return false;
  if (LOCATION_JUNK_RE.test(n)) return false;
  return COLOMBIA_DEPARTMENTS.some((dept) => (
    dept === n || dept.startsWith(`${n} `) || n.startsWith(`${dept} `) || dept.includes(n) || n.includes(dept)
  ));
}

export function isJunkCity(city: string) {
  const n = normalizeCaptureText(city);
  if (!n || n.length < 3) return true;
  if (LOCATION_JUNK_RE.test(n)) return true;
  if (/\d/.test(n)) return true;
  return false;
}

export function isPlausiblePersonName(name: string) {
  const cleaned = String(name || '').replace(/\s+/g, ' ').trim();
  const n = normalizeCaptureText(cleaned);
  if (!n || n.length < 3) return false;
  if (LOCATION_JUNK_RE.test(n)) return false;
  if (/\d/.test(n)) return false;
  if (/^(cra|carrera|calle|cl\.|av\.|avenida|centro|comercial|barrio|telf|tel\.|orden|fecha|estatus|tienda|final)/.test(n)) {
    return false;
  }
  const parts = cleaned.split(' ').filter(Boolean);
  return parts.length >= 1 && parts.length <= 6 && parts.every((part) => part.length >= 2);
}

function acceptCityDepartment(city: string, department: string) {
  const c = scrubLocationPart(city);
  const d = scrubLocationPart(department);
  if (!c || !d) return { city: '', department: '' };
  if (isJunkCity(c) || !isPlausibleDepartment(d)) return { city: '', department: '' };
  return { city: c, department: d };
}

/** Nombre desde ORDEN PARA por líneas (evita que el flat se coma toda la captura). */
function extractOrdenParaName(raw: string, flat: string) {
  const lines = String(raw || '')
    .split(/\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  for (let i = 0; i < lines.length; i += 1) {
    const labeled = lines[i].match(/ORDEN\s*PARA\s*:?\s*(.*)$/i);
    if (!labeled) continue;
    let name = labeled[1].trim();
    if (!name && lines[i + 1]) {
      const next = lines[i + 1];
      if (!/^(Cra|Carrera|Calle|Cl\.|Av\.|Avenida|Centro|Comercial|Barrio|Telf|Tel\.|FINAL|Tienda|Orden|#|RECLAMA)/i.test(next)) {
        name = next;
      }
    }
    name = name
      .replace(/\s+(?:Cra|Carrera|Calle|Cl\.|Av\.|Avenida|CARRERA|Centro|Comercial|Barrio|Condominio|RECLAMA|Telf|Tel\.|FINAL_ORDER|Tienda|Orden\s*#).*$/i, '')
      .trim();
    if (isPlausiblePersonName(name)) return name;
  }
  const fromFlat = captureAfterLabel(
    flat,
    /ORDEN\s*PARA\s*:?\s*([A-ZÁÉÍÓÚÑÜa-záéíóúñü ]{3,80}?)(?=\s+(?:Cra|Carrera|Calle|Cl\.|Av\.|Avenida|CARRERA|Centro|Comercial|Barrio|Condominio|RECLAMA|Telf|Tel\.|FINAL_ORDER|Tienda|Orden|#)|$)/i,
  );
  return isPlausiblePersonName(fromFlat) ? fromFlat : '';
}

function parseCityDepartment(blob: string) {
  // Cortar antes de Fecha de la Orden para no mezclar la columna derecha del capture
  const text = scrubLocationPart(String(blob || '').replace(/\s+/g, ' ').trim());
  const dash = text.match(
    /([A-ZÁÉÍÓÚÑÜa-záéíóúñü .']+?)\s*[-–—]\s*([A-ZÁÉÍÓÚÑÜa-záéíóúñü]{3,40})\b/,
  );
  if (dash) {
    let city = scrubLocationPart(dash[1].replace(/,\s*$/, ''));
    const cityBits = city.split(',').map((part) => part.trim()).filter(Boolean);
    if (cityBits.length > 1) city = cityBits[cityBits.length - 1];
    return acceptCityDepartment(city, dash[2]);
  }
  return { city: '', department: '' };
}

function cleanProductLabel(value: string) {
  return String(value || '')
    .replace(/^\d{4,}\s*[-–—:]?\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Solo productos: CALZADO VIVES → VIVES | FLEX-AIR → AIR-FLEX | CALZADO LINNER → LINNER */
const MODEL_ALIAS_RULES: Array<{ re: RegExp; code: string }> = [
  { re: /\bflex[\s_-]*air\b/i, code: 'AIR-FLEX' },
  { re: /\bair[\s_-]*flex\b/i, code: 'AIR-FLEX' },
  { re: /\blinner\b/i, code: 'LINNER' },
  { re: /\bvives\b/i, code: 'VIVES' },
];

const MODEL_LABEL_RE =
  /(?:CALZADO\s+)?(?:VIVES|LINNER|FLEX[\s_-]*AIR|AIR[\s_-]*FLEX)/i;

export function canonicalizeCaptureModel(label: string) {
  const cleaned = cleanProductLabel(label);
  if (!cleaned) return '';
  const norm = normalizeCaptureText(cleaned);
  for (const rule of MODEL_ALIAS_RULES) {
    if (rule.re.test(norm) || rule.re.test(cleaned)) return rule.code;
  }
  return cleaned.replace(/^calzado\s+/i, '').trim() || cleaned;
}

/** Partes de color (solo productos): "AZUL X BLANCO" → ["azul","blanco"] */
export function colorSides(color: string) {
  const base = normalizeCaptureText(color)
    .replace(/\btodo\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!base) return [] as string[];
  return base
    .split(/\s*[x×+/]\s*|\s+por\s+/i)
    .map((side) => side.trim())
    .filter((side) => side && side !== 'x');
}

/** Color tal cual o al revés (azul x blanco ↔ blanco x azul). */
export function colorsMatchCapture(a: string, b: string) {
  const sa = colorSides(a).sort();
  const sb = colorSides(b).sort();
  if (!sa.length || !sb.length) return false;
  if (sa.join('|') === sb.join('|')) return true;
  const fa = sa.join(' ');
  const fb = sb.join(' ');
  return fa === fb || fa.includes(fb) || fb.includes(fa);
}

type CaptureRefLike = {
  id: string;
  code: string;
  name: string;
  color: string;
};

/**
 * Match catálogo solo para productos. No fuerza color incorrecto.
 * Usar únicamente desde Exel.matchCaptureReference.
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
  return candidates.find((item) => colorsMatchCapture(item.color, colorKey)) || null;
}

function cleanProductColor(value: string) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .replace(/\s*[|\/]\s*TALLA\b.*$/i, '')
    .replace(/\s*TALLA\s*:?\s*\d{2}.*$/i, '')
    .replace(/\s*[|\/].*$/g, '')
    .replace(/\s*\$\s*.*$/, '')
    .replace(/\s+(?:Cant|Total|Subtotal|ID)\b.*$/i, '')
    .trim();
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
  const cleanedColor = cleanProductColor(color);
  if (!cleanedColor) return;
  products.push({
    code: canonicalizeCaptureModel(nameHint),
    nameHint,
    color: cleanedColor,
    size: String(size).trim(),
    pairs: 1,
    salePrice: 0,
    costPrice: 0,
  });
}

/** Todos los pares TALLA/COLOR dentro de un bloque (no solo el primero). */
function findAllSizeColorPairs(windowText: string) {
  const pairs: Array<{ size: string; color: string }> = [];
  const blockRe =
    /TALLA\s*:?\s*(\d{2})\s*(?:\n|\s)+COLOR\s*:?\s*([^\n$|]{2,48})|COLOR\s*:?\s*([^\n$|]{2,48}?)\s*(?:\n|\s)+TALLA\s*:?\s*(\d{2})/gi;
  let match: RegExpExecArray | null;
  while ((match = blockRe.exec(windowText))) {
    if (match[1] && match[2]) {
      pairs.push({ size: match[1], color: match[2] });
    } else if (match[3] && match[4]) {
      pairs.push({ size: match[4], color: match[3] });
    }
  }
  return pairs;
}

/**
 * Formato Dropi multilínea: cada par en líneas propias.
 * Mantiene el último modelo visto para el siguiente bloque TALLA/COLOR.
 */
function parseLineOrientedProducts(text: string, products: CaptureProduct[]) {
  const lines = String(text || '')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  let model = '';
  let size = '';
  let color = '';
  const modelRe = new RegExp(`(${MODEL_LABEL_RE.source})`, 'i');

  const tryCommit = () => {
    if (!model || !size || !color) return;
    pushProduct(products, model, size, color);
    size = '';
    color = '';
  };

  for (const line of lines) {
    if (/^(Subtotal|Costo del Env|Total Orden|Fulfillment|Notas|Historial)\b/i.test(line)) break;

    // Filas con | o / ya las resuelven los patrones de una línea
    if (/[|\/]/.test(line) && /TALLA/i.test(line) && /COLOR/i.test(line)) {
      const slashModel = line.match(modelRe);
      if (slashModel) {
        tryCommit();
        model = slashModel[1];
        size = '';
        color = '';
      }
      continue;
    }

    const modelHit = line.match(modelRe);
    if (modelHit) {
      tryCommit();
      model = modelHit[1];
    }

    const sizeHit = line.match(/TALLA\s*:?\s*(\d{2})/i);
    if (sizeHit) {
      if (size && color) tryCommit();
      size = sizeHit[1];
    }

    const colorHit = line.match(/COLOR\s*:?\s*(.+)$/i);
    if (colorHit) {
      if (size && color) tryCommit();
      color = cleanProductColor(colorHit[1]);
    }

    if (size && color) tryCommit();
  }
  tryCommit();
}

export function parseProducts(text: string): CaptureProduct[] {
  const products: CaptureProduct[] = [];
  // Solo producto: no se aplica repair al texto del header
  const normalized = String(text || '').replace(/\r/g, '\n');

  // Soporta | y / : "CALZADO VIVES / TALLA: 41 / COLOR: ARENA"
  const patterns = [
    /([A-ZÁÉÍÓÚÑÜ0-9][A-ZÁÉÍÓÚÑÜa-záéíóúñü0-9 ._-]{1,48}?)\s*[|\/]\s*TALLA\s*:\s*(\d{2})\s*[|\/]\s*COLOR\s*:\s*([^|\/\n$]+)/gi,
    /([A-ZÁÉÍÓÚÑÜ0-9][A-ZÁÉÍÓÚÑÜa-záéíóúñü0-9 ._-]{1,48}?)\s*[|\/]\s*COLOR\s*:\s*([^|\/\n$]+)\s*[|\/]\s*TALLA\s*:\s*(\d{2})/gi,
    new RegExp(
      `(${MODEL_LABEL_RE.source}[A-ZÁÉÍÓÚÑÜa-záéíóúñü0-9 ._-]{0,24}?)\\s+TALLA\\s*:?\\s*(\\d{2})\\s+COLOR\\s*:?\\s*([^|\\/\\n$]+)`,
      'gi',
    ),
    new RegExp(
      `(${MODEL_LABEL_RE.source}[A-ZÁÉÍÓÚÑÜa-záéíóúñü0-9 ._-]{0,24}?)\\s+COLOR\\s*:?\\s*([^|\\/\\n$]+?)\\s+TALLA\\s*:?\\s*(\\d{2})`,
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

  // Dropi: líneas separadas (2+ pares aunque OCR repita o omita el modelo)
  parseLineOrientedProducts(normalized, products);

  // Multilínea por ventana de modelo: TODOS los pares TALLA/COLOR del bloque
  const modelFindRe = new RegExp(`(${MODEL_LABEL_RE.source})`, 'gi');
  const modelHits = [...normalized.matchAll(modelFindRe)];
  for (let i = 0; i < modelHits.length; i += 1) {
    const hit = modelHits[i];
    const start = hit.index ?? 0;
    const end = i + 1 < modelHits.length
      ? (modelHits[i + 1].index ?? normalized.length)
      : Math.min(normalized.length, start + 320);
    const windowText = normalized.slice(start, end);
    if (/[|\/]/.test(windowText) && /TALLA\s*:?\s*\d{2}\s*[|\/]\s*COLOR|COLOR\s*:?\s*[^|\/\n]+[|\/]\s*TALLA/i.test(windowText)) {
      continue;
    }
    const pairs = findAllSizeColorPairs(windowText);
    if (pairs.length) {
      for (const pair of pairs) {
        pushProduct(products, hit[1], pair.size, pair.color);
      }
      continue;
    }
    const sizeMatch = windowText.match(/TALLA\s*:?\s*(\d{2})/i);
    const colorMatch = windowText.match(
      /COLOR\s*:?\s*([^\n$|]{2,48}?)(?=\s*(?:\n|\$|TALLA|ID\b|Subtotal|Cant|Total|\d{6,}\s*[-–—]|$))/i,
    ) || windowText.match(/COLOR\s*:?\s*([^\n$|]{2,48})/i);
    if (!sizeMatch || !colorMatch) continue;
    pushProduct(products, hit[1], sizeMatch[1], colorMatch[1]);
  }

  const seen = new Set<string>();
  return products.filter((item) => {
    const key = `${normalizeCaptureText(item.code)}|${colorSides(item.color).sort().join('|')}|${item.size}`;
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

  const fullName = extractOrdenParaName(raw, flat);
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
    const cityLine = flat.match(
      /,\s*([A-ZÁÉÍÓÚÑÜ .']+?)\s*[-–—]\s*([A-ZÁÉÍÓÚÑÜ]{3,40})\b(?=\s+(?:Telf|Tel\.|FINAL|Tienda|Fecha|Estatus|Orden)|$)/i,
    );
    if (cityLine) {
      const accepted = acceptCityDepartment(cityLine[1], cityLine[2]);
      city = accepted.city;
      department = accepted.department;
    }
  }
  // PTO/CIUDAD/DEPTO (reclama en oficina) y último "Ciudad - Depto" válido antes de Fecha/Telf
  if (!city) {
    const pto = flat.match(/\bPTO\/([A-ZÁÉÍÓÚÑÜa-záéíóúñü .]+?)\/([A-ZÁÉÍÓÚÑÜa-záéíóúñü .]+?)(?:\/|$)/i);
    if (pto) {
      const accepted = acceptCityDepartment(pto[1], pto[2]);
      city = accepted.city;
      department = accepted.department;
    }
  }
  if (!city) {
    const head = flat.split(/\b(?:Telf\.?|Fecha\s+de\s+la\s+Orden|FINAL_ORDER)\b/i)[0] || flat;
    const pairs = [...head.matchAll(/([A-ZÁÉÍÓÚÑÜ][A-ZÁÉÍÓÚÑÜa-záéíóúñü .']{2,40}?)\s*[-–—]\s*([A-ZÁÉÍÓÚÑÜ]{3,40})\b/g)];
    for (let i = pairs.length - 1; i >= 0; i -= 1) {
      let c = scrubLocationPart(pairs[i][1].replace(/,\s*$/, ''));
      const bits = c.split(',').map((part) => part.trim()).filter(Boolean);
      if (bits.length > 1) c = bits[bits.length - 1];
      if (/^(oficina|reclama|en\s+oficina|fecha|orden|tipo|tienda)/i.test(c)) continue;
      const accepted = acceptCityDepartment(c, pairs[i][2]);
      if (!accepted.city) continue;
      city = accepted.city;
      department = accepted.department;
      break;
    }
  }
  const location = acceptCityDepartment(city, department);
  city = location.city;
  department = location.department;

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
  if (city) hints.push(`city:${city}-${department}`);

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

function emptyCaptureParse(): CaptureParseResult {
  return {
    firstName: '',
    lastName: '',
    phone: '',
    city: '',
    department: '',
    guideNumber: '',
    orderNumber: '',
    transport: '',
    shipStatus: 'Enviado',
    orderDate: '',
    salePrice: 0,
    shippingPrice: 0,
    costPrice: 0,
    products: [],
    rawHints: [],
  };
}

export function sanitizeCaptureParse(parsed: CaptureParseResult): CaptureParseResult {
  const location = acceptCityDepartment(parsed.city, parsed.department);
  const fullName = `${parsed.firstName || ''} ${parsed.lastName || ''}`.trim();
  const nameOk = isPlausiblePersonName(fullName);
  return {
    ...parsed,
    firstName: nameOk ? parsed.firstName : '',
    lastName: nameOk ? parsed.lastName : '',
    city: location.city,
    department: location.department,
    phone: String(parsed.phone || '').replace(/\D/g, ''),
    guideNumber: String(parsed.guideNumber || '').replace(/\D/g, ''),
  };
}

export function scoreCaptureParse(parsed: CaptureParseResult): number {
  const p = sanitizeCaptureParse(parsed);
  let score = 0;
  if (p.firstName && p.lastName) score += 25;
  else if (p.firstName) score += 10;
  if (p.phone.length >= 10) score += 15;
  if (p.guideNumber.length >= 8) score += 15;
  if (p.city && p.department) score += 20;
  if (p.salePrice > 0) score += 10;
  if (p.shippingPrice > 0) score += 5;
  if (p.transport) score += 5;
  if (p.orderDate) score += 5;
  if (p.products.length) score += Math.min(20, p.products.length * 8);
  return score;
}

export function mergeCaptureParses(parses: CaptureParseResult[]): CaptureParseResult {
  if (!parses.length) return emptyCaptureParse();
  const sanitized = parses.map(sanitizeCaptureParse);
  const scores = sanitized.map(scoreCaptureParse);
  let bestIdx = 0;
  for (let i = 1; i < scores.length; i += 1) {
    if (scores[i] > scores[bestIdx]) bestIdx = i;
  }
  const base: CaptureParseResult = { ...sanitized[bestIdx], products: [...sanitized[bestIdx].products] };

  for (const other of sanitized) {
    if (!base.firstName && other.firstName) {
      base.firstName = other.firstName;
      base.lastName = other.lastName;
    }
    if (!base.phone && other.phone) base.phone = other.phone;
    if (!base.guideNumber && other.guideNumber) base.guideNumber = other.guideNumber;
    if (!base.orderNumber && other.orderNumber) base.orderNumber = other.orderNumber;
    if (!base.city && other.city) {
      base.city = other.city;
      base.department = other.department;
    }
    if (!base.transport && other.transport) base.transport = other.transport;
    if (!base.orderDate && other.orderDate) base.orderDate = other.orderDate;
    if (!base.salePrice && other.salePrice) base.salePrice = other.salePrice;
    if (!base.shippingPrice && other.shippingPrice) base.shippingPrice = other.shippingPrice;
    if (!base.costPrice && other.costPrice) base.costPrice = other.costPrice;
    if (other.products.length > base.products.length) base.products = [...other.products];
    if (other.shipStatus && other.shipStatus !== 'Enviado') base.shipStatus = other.shipStatus;
  }

  const merged = sanitizeCaptureParse(base);
  merged.rawHints = [
    ...merged.rawHints,
    `passes:${sanitized.length}`,
    `score:${scoreCaptureParse(merged)}`,
  ];
  return merged;
}

/**
 * Analiza la captura hasta 3 veces (varios OCR o variantes de texto),
 * cruza resultados y solo entonces entrega datos limpios.
 */
export function analyzeOrderCaptureText(ocrTexts: string | string[]): CaptureParseResult {
  const inputs = (Array.isArray(ocrTexts) ? ocrTexts : [ocrTexts])
    .map((text) => String(text || '').trim())
    .filter(Boolean);
  const primary = inputs[0] || '';
  const variants: string[] = [];
  if (inputs.length >= 3) {
    variants.push(inputs[0], inputs[1], inputs[2]);
  } else if (inputs.length === 2) {
    variants.push(inputs[0], inputs[1], inputs[0].replace(/\s{2,}/g, '\n'));
  } else {
    variants.push(primary);
    variants.push(primary.replace(/[|]+/g, '\n'));
    variants.push(primary.replace(/\s{2,}/g, '\n'));
  }
  while (variants.length < 3) variants.push(primary);

  const parsed = variants.slice(0, 3).map((text) => sanitizeCaptureParse(parseOrderCaptureText(text)));
  return mergeCaptureParses(parsed);
}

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

/** Ciudad/depto no debe comerse "Fecha de la Orden" de la columna derecha. */
export const SAMPLE_ORDER_CAPTURE_TEXT_CITY_DATE_LEAK = `
ORDEN PARA: ARMANDO RODRIGUEZ SUACHE
CENTRO COMERCIAL EL CHOCHO BARRIO CHINO SECTOR BAZURTO LOCAL 32, CARTAGENA - BOLIVAR Fecha de la Orden: 13/11/2026
Telf.: 3145512509
FINAL_ORDER
Tienda: WOOCOMMERCE-CALZADO EVALOOK
Orden #: 96858955
Estatus: ENTREGADO
Número de Guía: 240065842172
Compañía de envío: INTERRAPIDISIMO
2328588 - CALZADO VIVES / TALLA: 41 / COLOR: ARENA $ 130.000 $ 55.000 1 $ 130.000
Total Orden $ 130.000
`;

/** Dos pares VIVES distintos (mismo ID, color/talla diferentes) en formato Dropi multilínea. */
export const SAMPLE_ORDER_CAPTURE_TEXT_TWO_PAIRS_MULTILINE = `
ORDEN PARA: CARLOS BOHORQUEZ
CONDOMINIO LOS ALPES CASA 62 VIA AL CLUB DEL BOSQUE, SILVANIA - CUNDINAMARCA
Telf.: 3212027998
Tipo de orden: FINAL_ORDER
Tienda: WOOCOMERCE-CALZDO EVALOOK
Orden #: 98199302
Fecha de la Orden: 24/11/2026
Estatus: ENTREGADO
Número de Guía: 240066676054
Compañía de envío: INTERRAPIDISIMO
Tipo de Envío: CON RECAUDO
2328588 -
CALZADO VIVES
TALLA: 39
COLOR: VERDE OLIVA
$ 100.000 $ 55.000 1 $ 100.000
2328588 -
CALZADO VIVES
COLOR: GRIS CLARO
TALLA: 37
$ 100.000 $ 55.000 1 $ 100.000
Subtotal $ 168.750
Costo del Envío $ 31.250
Total Orden $ 200.000
`;

/** Un solo rótulo de modelo y dos bloques TALLA/COLOR (OCR omite el 2.º CALZADO VIVES). */
export const SAMPLE_ORDER_CAPTURE_TEXT_TWO_PAIRS_ONE_LABEL = `
ORDEN PARA: CARLOS BOHORQUEZ
SILVANIA - CUNDINAMARCA
Telf.: 3212027998
Número de Guía: 240066676054
Compañía de envío: INTERRAPIDISIMO
CALZADO VIVES
TALLA: 39
COLOR: VERDE OLIVA
$ 100.000 $ 55.000 1 $ 100.000
TALLA: 37
COLOR: GRIS CLARO
$ 100.000 $ 55.000 1 $ 100.000
Total Orden $ 200.000
`;

/** Basura de UI / color no debe entrar como ciudad-depto. */
export const SAMPLE_ORDER_CAPTURE_TEXT_JUNK_LOCATION = `
ORDEN PARA: ARMANDO RODRIGUEZ SUACHE
CENTRO COMERCIAL EL CHOCHO, Pares Talla Precio ref. Subtotal - VERDE
Telf.: 3145512509
FINAL_ORDER
Orden #: 96858955
Fecha de la Orden: 13/11/2026
Estatus: ENTREGADO
Número de Guía: 240065842172
Compañía de envío: INTERRAPIDISIMO
2328588 - CALZADO VIVES / TALLA: 41 / COLOR: ARENA $ 130.000 $ 55.000 1 $ 130.000
Total Orden $ 130.000
`;

/** Solo productos multilínea (no altera asserts de header). */
export const SAMPLE_ORDER_CAPTURE_TEXT_PRODUCTS_MULTILINE = `
ORDEN PARA: JAIME RUBIO
CALLE 6 #3-171 BARRIO CENTRO, FLORIDA - VALLE
Telf.: 3168270226
FINAL_ORDER
Orden #: 98199558
Fecha de la Orden: 24/11/2026
Estatus: ENTREGADO
Número de Guía: 240066676045
Compañía de envío: INTERRAPIDISIMO
CALZADO VIVES
TALLA: 37
COLOR: VERDE OLIVA
$ 100.000 $ 55.000 1 $ 100.000
CALZADO VIVES
TALLA: 37
COLOR: TODO NEGRO
$ 100.000 $ 55.000 1 $ 100.000
CALZADO LINNER
COLOR:TODO NEGRO
TALLA:40
$ 100.000 $ 55.000 1 $ 100.000
CALZADO LINNER
TALLA:40
COLOR:AZUL X BLANCO
$ 100.000 $ 55.000 1 $ 100.000
FLEX-AIR
TALLA: 41
COLOR: MIEL X AZUL
$ 100.000 $ 55.000 1 $ 100.000
FLEX-AIR
TALLA: 41
COLOR: NEGRO X NARANJA
$ 100.000 $ 55.000 1 $ 100.000
Total Orden $ 200.000
`;
