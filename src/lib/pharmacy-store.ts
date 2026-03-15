import { neon } from '@neondatabase/serverless';

function getSQL() {
  return neon(process.env.POSTGRES_URL!);
}

export interface Pharmacy {
  id: string;
  name: string;
  address: string;
  zip: string;
  phone: string | null;
  fax: string | null;
  lat: number;
  lng: number;
  confidence: number;
  source: string;
  verifiedAt: string | null;
  addedAt: string;
}

function rowToPharmacy(row: any): Pharmacy {
  return {
    id: row.id,
    name: row.name,
    address: row.address || '',
    zip: row.zip,
    phone: row.phone,
    fax: row.fax,
    lat: row.lat || 0,
    lng: row.lng || 0,
    confidence: row.confidence || 0.5,
    source: row.source || '',
    verifiedAt: row.verified_at ? new Date(row.verified_at).toISOString() : null,
    addedAt: row.added_at ? new Date(row.added_at).toISOString() : new Date().toISOString(),
  };
}

export async function getAllPharmacies(): Promise<Pharmacy[]> {
  const sql = getSQL();
  const rows = await sql`SELECT * FROM pharmacies ORDER BY added_at DESC`;
  return rows.map(rowToPharmacy);
}

export async function getPharmaciesByZip(zip: string): Promise<Pharmacy[]> {
  const sql = getSQL();
  const rows = await sql`SELECT * FROM pharmacies WHERE zip = ${zip} ORDER BY confidence DESC`;
  return rows.map(rowToPharmacy);
}

export async function addPharmacy(pharmacy: Pharmacy): Promise<void> {
  const sql = getSQL();
  await sql`INSERT INTO pharmacies (id, name, address, zip, phone, fax, lat, lng, confidence, source, verified_at, added_at)
    VALUES (${pharmacy.id}, ${pharmacy.name}, ${pharmacy.address}, ${pharmacy.zip},
      ${pharmacy.phone}, ${pharmacy.fax}, ${pharmacy.lat}, ${pharmacy.lng},
      ${pharmacy.confidence}, ${pharmacy.source}, ${pharmacy.verifiedAt ? new Date(pharmacy.verifiedAt) : null}, NOW())
    ON CONFLICT (id) DO UPDATE SET
      confidence = EXCLUDED.confidence,
      fax = EXCLUDED.fax,
      verified_at = EXCLUDED.verified_at,
      source = EXCLUDED.source`;
}

export async function deletePharmacy(id: string): Promise<boolean> {
  const sql = getSQL();
  const result = await sql`DELETE FROM pharmacies WHERE id = ${id}`;
  return result.length >= 0;
}

export async function getStats() {
  const sql = getSQL();
  const countResult = await sql`SELECT COUNT(*) as total, COUNT(DISTINCT zip) as zips FROM pharmacies`;
  const lastResult = await sql`SELECT added_at FROM pharmacies ORDER BY added_at DESC LIMIT 1`;
  return {
    totalPharmacies: parseInt(countResult[0]?.total || '0'),
    zipCodes: parseInt(countResult[0]?.zips || '0'),
    lastLookupDate: lastResult[0]?.added_at ? new Date(lastResult[0].added_at).toISOString() : null,
  };
}

export async function pharmacyExists(name: string, zip: string): Promise<boolean> {
  const sql = getSQL();
  const rows = await sql`SELECT id FROM pharmacies WHERE LOWER(name) = LOWER(${name}) AND zip = ${zip} LIMIT 1`;
  return rows.length > 0;
}

// Failed fax tracking
export async function isFailedFax(faxNumber: string): Promise<boolean> {
  const sql = getSQL();
  const rows = await sql`SELECT fax_number FROM failed_fax WHERE fax_number = ${faxNumber}`;
  return rows.length > 0;
}

export async function addFailedFax(faxNumber: string, pharmacyName: string): Promise<void> {
  const sql = getSQL();
  await sql`INSERT INTO failed_fax (fax_number, pharmacy_name) VALUES (${faxNumber}, ${pharmacyName}) ON CONFLICT DO NOTHING`;
}
