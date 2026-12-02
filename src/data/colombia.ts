import { COLOMBIA_CITIES_RAW } from './colombiaCities';

export type ColombiaCity = {
  code: string;
  city: string;
  department: string;
};

export const COLOMBIA_CITIES = COLOMBIA_CITIES_RAW as unknown as ColombiaCity[];

function normCityKey(value: string) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function findColombiaCity(codeOrLabel: string) {
  const text = String(codeOrLabel || '').trim();
  if (!text) return null;
  const byCode = COLOMBIA_CITIES.find((item) => item.code === text);
  if (byCode) return byCode;
  const lower = normCityKey(text);
  const exact = COLOMBIA_CITIES.find((item) => (
    normCityKey(`${item.city}, ${item.department}`) === lower
    || normCityKey(`${item.city} — ${item.department}`) === lower
    || normCityKey(item.city) === lower
  ));
  if (exact) return exact;

  // "Cartagena, Bolivar" → "Cartagena de Indias, Bolívar"
  const parts = lower.split(/\s*[,—-]\s*/).map((part) => part.trim()).filter(Boolean);
  if (parts.length >= 2) {
    const [cityPart, deptPart] = parts;
    const fuzzy = COLOMBIA_CITIES.find((item) => {
      const ic = normCityKey(item.city);
      const id = normCityKey(item.department);
      const deptOk = id === deptPart || id.includes(deptPart) || deptPart.includes(id);
      const cityOk = ic === cityPart || ic.startsWith(`${cityPart} `) || cityPart.startsWith(`${ic} `);
      return deptOk && cityOk;
    });
    if (fuzzy) return fuzzy;
  }
  return null;
}

export function cityOptionLabel(item: ColombiaCity) {
  return `${item.city} — ${item.department}`;
}
