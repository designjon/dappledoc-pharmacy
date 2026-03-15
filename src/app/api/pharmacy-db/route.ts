import { NextRequest, NextResponse } from 'next/server';
import { getAllPharmacies, getPharmaciesByZip, deletePharmacy, addPharmacy, getStats } from '@/lib/pharmacy-store';

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const action = searchParams.get('action');
  const zip = searchParams.get('zip');

  if (action === 'stats') {
    const stats = await getStats();
    return NextResponse.json(stats);
  }

  if (action === 'export') {
    const pharmacies = await getAllPharmacies();
    const headers = ['name', 'address', 'zip', 'phone', 'fax', 'confidence', 'source', 'addedAt'];
    const csv = [
      headers.join(','),
      ...pharmacies.map(p =>
        headers.map(h => `"${String((p as any)[h] || '').replace(/"/g, '""')}"`).join(',')
      )
    ].join('\n');

    return new NextResponse(csv, {
      headers: {
        'Content-Type': 'text/csv',
        'Content-Disposition': 'attachment; filename="pharmacy-directory.csv"',
      },
    });
  }

  const pharmacies = zip ? await getPharmaciesByZip(zip) : await getAllPharmacies();
  return NextResponse.json(pharmacies);
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const id = `ph_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    await addPharmacy({
      id,
      name: body.name || '',
      address: body.address || '',
      zip: body.zip || '',
      phone: body.phone || null,
      fax: body.fax || null,
      lat: body.lat || 0,
      lng: body.lng || 0,
      confidence: body.confidence || 0.8,
      source: 'manual',
      verifiedAt: null,
      addedAt: new Date().toISOString(),
    });
    return NextResponse.json({ success: true, id });
  } catch (error) {
    return NextResponse.json({ error: 'Failed to add pharmacy' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get('id');
  if (!id) {
    return NextResponse.json({ error: 'id required' }, { status: 400 });
  }
  const deleted = await deletePharmacy(id);
  return NextResponse.json({ success: deleted });
}
