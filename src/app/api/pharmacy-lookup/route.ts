import { NextRequest, NextResponse } from 'next/server';
import { getAllPharmacies, getPharmaciesByZip, type Pharmacy } from '@/lib/pharmacy-store';
import { neon } from '@neondatabase/serverless';

function getSQL() {
  return neon(process.env.POSTGRES_URL!);
}

interface PharmacyResult {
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
  isInDatabase: boolean;
  distance?: number;
  chain?: string;
}

function haversineDistance(lat1: number, lng1: number, lat2: number, lng2: number): number {
  // Returns distance in miles (approximate)
  const dlat = (lat2 - lat1) * 69.0;
  const dlng = (lng2 - lng1) * 54.6;
  return Math.sqrt(dlat * dlat + dlng * dlng);
}

function detectChain(name: string): string {
  const n = name.toLowerCase();
  if (n.includes('walgreen')) return 'Walgreens';
  if (n.includes('cvs')) return 'CVS';
  if (n.includes('walmart')) return 'Walmart';
  if (n.includes('mariano')) return 'Marianos';
  if (n.includes('osco')) return 'Osco';
  if (n.includes('costco')) return 'Costco';
  if (n.includes('target')) return 'Target';
  return 'Independent';
}

// Geocode a zip code using Google
const GOOGLE_MAPS_API_KEY = process.env.GOOGLE_MAPS_API_KEY || 'AIzaSyDLcyvmqAenV8B4pVd4BSgRU8txOnzwfOw';

async function geocodeZip(zip: string): Promise<{ lat: number; lng: number } | null> {
  try {
    const resp = await fetch(
      `https://maps.googleapis.com/maps/api/geocode/json?address=${zip}&components=country:US&key=${GOOGLE_MAPS_API_KEY}`
    );
    const data = await resp.json();
    if (data.results?.length) {
      return data.results[0].geometry.location;
    }
  } catch {}
  return null;
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const zip = searchParams.get('zip');
  const radius = parseFloat(searchParams.get('radius') || '10'); // miles

  if (!zip || !/^\d{5}$/.test(zip)) {
    return NextResponse.json({ error: 'Valid 5-digit ZIP code required' }, { status: 400 });
  }

  try {
    const sql = getSQL();

    // Get coordinates for the searched zip
    const coords = await geocodeZip(zip);
    if (!coords) {
      return NextResponse.json({ error: 'ZIP code not found' }, { status: 404 });
    }

    // Query all pharmacies with fax numbers
    // For pharmacies with lat/lng, compute distance; for those without, match by zip prefix
    const zipPrefix = zip.slice(0, 3);
    
    const rows = await sql`
      SELECT *, 
        CASE 
          WHEN lat != 0 AND lng != 0 THEN
            SQRT(POW((lat - ${coords.lat}) * 69.0, 2) + POW((lng - ${coords.lng}) * 54.6, 2))
          ELSE 999
        END as distance
      FROM pharmacies
      WHERE 
        fax IS NOT NULL 
        AND fax != ''
        AND (
          -- Has coordinates: use radius
          (lat != 0 AND lng != 0 AND 
            SQRT(POW((lat - ${coords.lat}) * 69.0, 2) + POW((lng - ${coords.lng}) * 54.6, 2)) <= ${radius}
          )
          OR
          -- No coordinates: match by zip prefix
          (lat = 0 AND zip LIKE ${zipPrefix + '%'})
        )
      ORDER BY 
        -- Verified first
        CASE WHEN verified_at IS NOT NULL THEN 0 ELSE 1 END,
        -- Then by distance
        CASE 
          WHEN lat != 0 AND lng != 0 THEN
            SQRT(POW((lat - ${coords.lat}) * 69.0, 2) + POW((lng - ${coords.lng}) * 54.6, 2))
          ELSE 999
        END
      LIMIT 30
    `;

    const results: PharmacyResult[] = rows.map((row: any) => ({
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
      isInDatabase: true,
      distance: row.distance < 999 ? Math.round(row.distance * 100) / 100 : undefined,
      chain: detectChain(row.name),
    }));

    const verified = results.filter(r => r.verifiedAt).length;
    const unverified = results.filter(r => !r.verifiedAt).length;

    return NextResponse.json({
      results,
      source: 'unified_database',
      message: `Found ${results.length} pharmacies (${verified} verified, ${unverified} unverified)`,
      searchCoords: coords,
    });
  } catch (error) {
    console.error('Pharmacy lookup error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
