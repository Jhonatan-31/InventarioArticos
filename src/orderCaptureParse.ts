export type CaptureShipStatus = 'Enviado' | 'Problema' | 'Devolución' | 'Entregado';
export type CaptureTransport = 'Interrapidisimo' | 'Coordinadora' | 'Envia' | 'TCC' | '';

export type CaptureProduct = {
  code: string;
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
  // 200.000 | 200,000 | 200000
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
  if (/devoluc/.test(text)) return 'Devolución';
  if (/entregad/.test(text)) return 'Entregado';
  if (
    /intento\s+de\s+entrega|afectad|problema|novedad|retras|demor|fallid|rechaz|sin\s+novedad\s+no/
      .test(text)
  ) {
    return 'Problema';
  }
  if (
    /procesamiento|guia\s+generada|generada|preparado|transportadora|terminal|origen|transporte|bodega|transito|tr[aá]nsito|en\s+ruta|despach/
      .test(text)
  ) {
    return 'Enviado';
  }
  return 'Enviado';
}

export function mapCaptureTransport(raw: string): CaptureTransport {
  const text = normalizeCaptureText(raw)
    .replace(/[^a-z0-9]/g, '');
  if (!text) return '';
  if (text.includes('interrapid')) return 'Interrapidisimo';
  if (text.includes('coordinadora')) return 'Coordinadora';
  if (text.includes('envia') || text.includes('envía')) return 'Envia';
  if (text === 'tcc' || text.includes('tcc')) return 'TCC';
  const hit = TRANSPORTS.find((item) => normalizeCaptureText(item).replace(/[^a-z0-9]/g, '') === text);
  return hit || '';
}

function captureAfterLabel(text: string, labels: RegExp) {
  const match = text.match(labels);
  return match?.[1]?.replace(/\s+/g, ' ').trim() || '';
}

function parseOrderDate(raw: string) {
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

function parseProducts(text: string): CaptureProduct[] {
  const products: CaptureProduct[] = [];
  // Prefer codes with letters (FLEX-AIR), ignore numeric IDs like 2288891.
  const patterns = [
    /([A-Z][A-Z0-9]*[A-Z][A-Z0-9._-]*)\s*\|\s*TALLA\s*:\s*(\d{2})\s*\|\s*COLOR\s*:\s*([^|\n$]+)/gi,
    /([A-Z][A-Z0-9]*[A-Z][A-Z0-9._-]*)\s*\|\s*COLOR\s*:\s*([^|\n$]+)\s*\|\s*TALLA\s*:\s*(\d{2})/gi,
  ];
  for (const lineRe of patterns) {
    let match: RegExpExecArray | null;
    while ((match = lineRe.exec(text))) {
      const code = String(match[1] || '').trim();
      const size = String(match[2].length === 2 && /^\d{2}$/.test(match[2]) ? match[2] : match[3] || '').trim();
      const color = String(match[2].length === 2 && /^\d{2}$/.test(match[2]) ? match[3] : match[2] || '')
        .replace(/\s+/g, ' ')
        .replace(/\s*\$\s*.*$/, '')
        .trim();
      if (!code || !size) continue;
      if (/^(id|descripcion|precio|cant|total)$/i.test(code)) continue;
      products.push({
        code,
        color,
        size,
        pairs: 1,
        salePrice: 0,
        costPrice: 0,
      });
    }
  }

  const seen = new Set<string>();
  return products.filter((item) => {
    const key = `${item.code}|${item.color}|${item.size}`.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function parseOrderCaptureText(ocrText: string): CaptureParseResult {
  const raw = String(ocrText || '').replace(/\r/g, '\n');
  const flat = raw.replace(/\n+/g, ' ');
  const hints: string[] = [];

  const fullName = captureAfterLabel(
    flat,
    /ORDEN\s*PARA\s*:?\s*([A-ZÁÉÍÓÚÑÜa-záéíóúñü ]{3,80}?)(?=\s+(?:Cra|Carrera|Calle|Cl\.|Av\.|Avenida|Telf|Tel\.|FINAL_ORDER|Tienda|Orden|#)|$)/i,
  ) || captureAfterLabel(flat, /ORDEN\s*PARA\s*:?\s*([^\n]+)/i);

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
  ) || captureAfterLabel(flat, /Estatus\s*:?\s*([^\n]+)/i);

  const transportRaw = captureAfterLabel(
    flat,
    /Compa[nñ][ií]a\s+de\s+env[ií]o\s*:?\s*([A-ZÁÉÍÓÚÑÜa-záéíóúñü0-9 ]{3,40}?)(?=\s+(?:Tipo\s+de\s+Env|ID|Descripci|Estatus)|$)/i,
  ) || captureAfterLabel(flat, /Compa[nñ][ií]a\s+de\s+env[ií]o\s*:?\s*([^\n]+)/i);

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

  // City near address line before phone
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
  // En líneas de producto suele ir $ venta $ proveedor; el menor es fabricación.
  const pairMoney = [...raw.matchAll(/\$\s*([0-9][0-9.]*)\s+\$\s*([0-9][0-9.]*)/g)];
  const costPrice = pairMoney.reduce((sum, item) => {
    const a = parseMoneyCapture(item[1]);
    const b = parseMoneyCapture(item[2]);
    if (!a || !b) return sum;
    return sum + Math.min(a, b);
  }, 0);

  return {
    firstName,
    lastName,
    phone,
    city,
    department,
    guideNumber,
    orderNumber,
    transport: mapCaptureTransport(transportRaw),
    shipStatus: mapCaptureShipStatus(statusRaw),
    orderDate: parseOrderDate(dateRaw),
    salePrice,
    shippingPrice,
    costPrice,
    products,
    rawHints: hints,
  };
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
