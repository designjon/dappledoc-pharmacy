import { NextRequest, NextResponse } from 'next/server';
import { addPharmacy, type Pharmacy } from '@/lib/pharmacy-store';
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

function formatPhone(areaCode: string, number: string): string {
  const clean = number.replace(/\D/g, '').trim();
  if (clean.length === 7) {
    return `(${areaCode}) ${clean.slice(0, 3)}-${clean.slice(3)}`;
  }
  return `(${areaCode}) ${clean}`;
}

function titleCase(str: string): string {
  return str.toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
}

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

// Live fetch from Walgreens API — results are auto-verified (they include fax)
async function fetchWalgreensLive(zip: string, lat: number, lng: number): Promise<PharmacyResult[]> {
  try {
    const response = await fetch('https://www.walgreens.com/locator/v1/stores/search?requestor=search', {
      method: 'POST',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      body: JSON.stringify({
        r: '10', lat: String(lat), lng: String(lng),
        zip, requestor: 'search', s: '25', p: '1', type: 'pharmacy'
      }),
    });

    if (!response.ok) return [];
    const data = await response.json();
    if (!data.results?.length) return [];

    return data.results
      .filter((s: any) => s.distance <= 10)
      .slice(0, 15)
      .map((item: any): PharmacyResult => {
        const s = item.store || {};
        const phone = s.phone || {};
        const addr = s.address || {};
        const areaCode = phone.areaCode || '';
        const faxNum = (phone.faxNumber || '').trim();
        const hasFax = faxNum && faxNum.length >= 7 && areaCode;

        const dlat = ((parseFloat(item.latitude) || lat) - lat) * 69.0;
        const dlng = ((parseFloat(item.longitude) || lng) - lng) * 54.6;
        const dist = Math.round(Math.sqrt(dlat * dlat + dlng * dlng) * 100) / 100;

        return {
          id: `wag_${item.storeNumber || Date.now()}`,
          name: `Walgreens #${item.storeNumber}`,
          address: `${titleCase(addr.street || '')}, ${titleCase(addr.city || '')}, ${addr.state || ''} ${addr.zip || ''}`,
          zip: addr.zip || zip,
          phone: areaCode && phone.number ? formatPhone(areaCode, phone.number.trim()) : null,
          fax: hasFax ? formatPhone(areaCode, faxNum) : null,
          lat: parseFloat(item.latitude) || lat,
          lng: parseFloat(item.longitude) || lng,
          confidence: hasFax ? 0.95 : 0.6,
          source: 'walgreens_api',
          verifiedAt: hasFax ? new Date().toISOString() : null,
          addedAt: new Date().toISOString(),
          isInDatabase: false,
          distance: dist,
          chain: 'Walgreens',
        };
      });
  } catch (err) {
    console.error('Walgreens live API error:', err);
    return [];
  }
}

// Live fetch from NPI Registry — results are unverified
async function fetchNPILive(zip: string, city: string, state: string): Promise<PharmacyResult[]> {
  try {
    // Search by city+state for broader results
    const url = `https://npiregistry.cms.hhs.gov/api/?version=2.1&taxonomy_description=pharmacy&city=${encodeURIComponent(city)}&state=${state}&limit=50`;
    const resp = await fetch(url);
    const data = await resp.json();
    if (!data.results?.length) return [];

    return data.results
      .map((item: any) => {
        const loc = item.addresses?.find((a: any) => a.address_purpose === 'LOCATION') || item.addresses?.[0];
        if (!loc) return null;
        const name = item.other_names?.[0]?.organization_name || item.basic?.organization_name || 'Unknown';
        if (name.toLowerCase().includes('walgreen')) return null; // Skip walgreens, we get those live
        const fax = loc.fax_number || null;
        if (!fax) return null; // Only include if they have a fax

        return {
          id: `npi_${item.number}`,
          name,
          address: `${loc.address_1}, ${loc.city}, ${loc.state} ${(loc.postal_code || '').slice(0, 5)}`,
          zip: (loc.postal_code || '').slice(0, 5),
          phone: loc.telephone_number || null,
          fax,
          lat: 0,
          lng: 0,
          confidence: 0.5,
          source: 'npi_registry',
          verifiedAt: null,
          addedAt: new Date().toISOString(),
          isInDatabase: false,
          chain: detectChain(name),
        } as PharmacyResult;
      })
      .filter(Boolean) as PharmacyResult[];
  } catch (err) {
    console.error('NPI live API error:', err);
    return [];
  }
}

// Reverse geocode to get city/state from coords
async function reverseGeocode(lat: number, lng: number): Promise<{ city: string; state: string } | null> {
  try {
    const resp = await fetch(
      `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${GOOGLE_MAPS_API_KEY}`
    );
    const data = await resp.json();
    if (data.results?.length) {
      const components = data.results[0].address_components || [];
      const city = components.find((c: any) => c.types.includes('locality'))?.long_name || '';
      const state = components.find((c: any) => c.types.includes('administrative_area_level_1'))?.short_name || '';
      return { city, state };
    }
  } catch {}
  return null;
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const zip = searchParams.get('zip');
  const radius = parseFloat(searchParams.get('radius') || '10');

  if (!zip || !/^\d{5}$/.test(zip)) {
    return NextResponse.json({ error: 'Valid 5-digit ZIP code required' }, { status: 400 });
  }

  try {
    const sql = getSQL();
    const coords = await geocodeZip(zip);
    if (!coords) {
      return NextResponse.json({ error: 'ZIP code not found' }, { status: 404 });
    }

    // Step 1: Check our database first
    const zipPrefix = zip.slice(0, 3);
    const dbRows = await sql`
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
          (lat != 0 AND lng != 0 AND 
            SQRT(POW((lat - ${coords.lat}) * 69.0, 2) + POW((lng - ${coords.lng}) * 54.6, 2)) <= ${radius}
          )
          OR
          (lat = 0 AND zip LIKE ${zipPrefix + '%'})
        )
      ORDER BY 
        CASE WHEN verified_at IS NOT NULL THEN 0 ELSE 1 END,
        CASE 
          WHEN lat != 0 AND lng != 0 THEN
            SQRT(POW((lat - ${coords.lat}) * 69.0, 2) + POW((lng - ${coords.lng}) * 54.6, 2))
          ELSE 999
        END
      LIMIT 30
    `;

    const dbResults: PharmacyResult[] = dbRows.map((row: any) => ({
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

    // Step 2: If we have fewer than 5 results, this zip isn't well covered — go live
    let liveWalgreens: PharmacyResult[] = [];
    let liveNPI: PharmacyResult[] = [];
    const hasEnoughWalgreens = dbResults.filter(r => r.chain === 'Walgreens').length >= 3;

    if (!hasEnoughWalgreens) {
      // Hit Walgreens API live
      liveWalgreens = await fetchWalgreensLive(zip, coords.lat, coords.lng);
      
      // Save Walgreens results to DB immediately (they're verified)
      const existingIds = new Set(dbResults.map(r => r.id));
      for (const wag of liveWalgreens) {
        if (!existingIds.has(wag.id) && wag.fax) {
          try {
            await addPharmacy({
              id: wag.id,
              name: wag.name,
              address: wag.address,
              zip: wag.zip,
              phone: wag.phone,
              fax: wag.fax,
              lat: wag.lat,
              lng: wag.lng,
              confidence: 0.95,
              source: 'walgreens_api',
              verifiedAt: new Date().toISOString(),
              addedAt: new Date().toISOString(),
            });
            wag.isInDatabase = true;
          } catch (err) {
            console.error('Failed to save Walgreens:', err);
          }
        }
      }

      // Also hit NPI for local pharmacies
      const geo = await reverseGeocode(coords.lat, coords.lng);
      if (geo?.city && geo?.state) {
        liveNPI = await fetchNPILive(zip, geo.city, geo.state);
        
        // Save NPI results to DB (unverified)
        for (const npi of liveNPI) {
          if (!existingIds.has(npi.id) && npi.fax) {
            try {
              await addPharmacy({
                id: npi.id,
                name: npi.name,
                address: npi.address,
                zip: npi.zip,
                phone: npi.phone,
                fax: npi.fax,
                lat: 0,
                lng: 0,
                confidence: 0.5,
                source: 'npi_registry',
                verifiedAt: null,
                addedAt: new Date().toISOString(),
              });
              npi.isInDatabase = true;
            } catch (err) {
              // Likely duplicate, skip
            }
          }
        }
      }
    }

    // Merge: DB results first, then live results that aren't already in DB
    const seen = new Set(dbResults.map(r => r.id));
    const merged = [...dbResults];
    
    for (const r of [...liveWalgreens, ...liveNPI]) {
      if (!seen.has(r.id)) {
        seen.add(r.id);
        merged.push(r);
      }
    }

    // Sort: verified first, then by distance
    merged.sort((a, b) => {
      const aVerified = a.verifiedAt || a.confidence >= 0.95 ? 0 : 1;
      const bVerified = b.verifiedAt || b.confidence >= 0.95 ? 0 : 1;
      if (aVerified !== bVerified) return aVerified - bVerified;
      const aDist = a.distance ?? 999;
      const bDist = b.distance ?? 999;
      return aDist - bDist;
    });

    const verified = merged.filter(r => r.verifiedAt || r.confidence >= 0.95).length;
    const unverified = merged.filter(r => !r.verifiedAt && r.confidence < 0.95).length;
    const fromLive = liveWalgreens.length + liveNPI.length;

    return NextResponse.json({
      results: merged,
      source: fromLive > 0 ? 'database+live' : 'database',
      message: `Found ${merged.length} pharmacies (${verified} verified, ${unverified} unverified${fromLive > 0 ? `, ${fromLive} fetched live` : ''})`,
      searchCoords: coords,
    });
  } catch (error) {
    console.error('Pharmacy lookup error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
