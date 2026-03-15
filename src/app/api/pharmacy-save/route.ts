import { NextRequest, NextResponse } from 'next/server';
import { addPharmacy } from '@/lib/pharmacy-store';

export async function POST(request: NextRequest) {
  try {
    const pharmacy = await request.json();

    if (!pharmacy.name || !pharmacy.zip) {
      return NextResponse.json({ error: 'name and zip required' }, { status: 400 });
    }

    const id = pharmacy.id?.startsWith('temp_') || pharmacy.id?.startsWith('wag_') || pharmacy.id?.startsWith('gp_')
      ? `ph_${Date.now()}_${Math.random().toString(36).slice(2)}`
      : pharmacy.id || `ph_${Date.now()}_${Math.random().toString(36).slice(2)}`;

    await addPharmacy({
      id,
      name: pharmacy.name,
      address: pharmacy.address || '',
      zip: pharmacy.zip,
      phone: pharmacy.phone || null,
      fax: pharmacy.fax || null,
      lat: pharmacy.lat || 0,
      lng: pharmacy.lng || 0,
      confidence: pharmacy.confidence || 0.5,
      source: pharmacy.source || 'manual',
      verifiedAt: pharmacy.verifiedAt || null,
      addedAt: new Date().toISOString(),
    });

    return NextResponse.json({ success: true, id });
  } catch (error) {
    console.error('Save error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
