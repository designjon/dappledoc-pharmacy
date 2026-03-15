import { NextRequest, NextResponse } from 'next/server';
import { neon } from '@neondatabase/serverless';

function getSQL() {
  return neon(process.env.POSTGRES_URL!);
}

// POST: Bulk import pharmacies from our unified dataset
export async function POST(request: NextRequest) {
  try {
    const { pharmacies, clearExisting } = await request.json();

    if (!Array.isArray(pharmacies) || pharmacies.length === 0) {
      return NextResponse.json({ error: 'pharmacies array required' }, { status: 400 });
    }

    const sql = getSQL();

    if (clearExisting) {
      await sql`DELETE FROM pharmacies`;
    }

    let imported = 0;
    let skipped = 0;

    // Process in batches of 50
    for (let i = 0; i < pharmacies.length; i += 50) {
      const batch = pharmacies.slice(i, i + 50);
      
      for (const p of batch) {
        try {
          await sql`INSERT INTO pharmacies (id, name, address, zip, phone, fax, lat, lng, confidence, source, verified_at, added_at)
            VALUES (
              ${p.id},
              ${p.name},
              ${p.address},
              ${p.zip},
              ${p.phone || null},
              ${p.fax || null},
              ${p.lat || 0},
              ${p.lng || 0},
              ${p.confidence || 0.5},
              ${p.source || 'import'},
              ${p.verifiedAt ? new Date(p.verifiedAt) : null},
              NOW()
            )
            ON CONFLICT (id) DO UPDATE SET
              name = EXCLUDED.name,
              address = EXCLUDED.address,
              phone = EXCLUDED.phone,
              fax = EXCLUDED.fax,
              lat = EXCLUDED.lat,
              lng = EXCLUDED.lng,
              confidence = EXCLUDED.confidence,
              source = EXCLUDED.source,
              verified_at = EXCLUDED.verified_at`;
          imported++;
        } catch (err) {
          console.error(`Failed to import ${p.name}:`, err);
          skipped++;
        }
      }
    }

    return NextResponse.json({
      success: true,
      imported,
      skipped,
      total: pharmacies.length,
    });
  } catch (error) {
    console.error('Import error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
