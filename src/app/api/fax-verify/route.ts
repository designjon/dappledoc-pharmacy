import { NextRequest, NextResponse } from 'next/server';
import { isFailedFax, addFailedFax } from '@/lib/pharmacy-store';

const PHAXIO_API_KEY = 'jl1ry8iua5vmcjl5enc0ggrv2s4tpg8b0ty6l00j';
const PHAXIO_API_SECRET = '9y26f1uqjmdz79nwwse2nh8wn60i96emvu2cedfc';
const DAILY_CAP = 20;

// In-memory tracking (resets on cold start, fine for prototype)
const verificationLog: Map<string, { phaxioId: string; pharmacyName: string; sentAt: string; status: string }> = new Map();
const failedFaxNumbers: Set<string> = new Set();
let todayKey = '';
let todayCount = 0;

function getTodayKey(): string {
  return new Date().toISOString().split('T')[0];
}

function checkDailyReset() {
  const today = getTodayKey();
  if (today !== todayKey) {
    todayKey = today;
    todayCount = 0;
  }
}

// Generate a simple HTML page for the test fax
function generateFaxHtml(pharmacyName: string, faxNumber: string): string {
  return `<html><body style="font-family:Arial,sans-serif;padding:40px;">
<h1 style="color:#00236A;">DappleDoc</h1>
<h2>Pharmacy Fax Verification</h2>
<hr/>
<p>This is an automated test fax from <strong>DappleDoc</strong> to verify this fax line is active.</p>
<table style="margin:20px 0;">
<tr><td><strong>Pharmacy:</strong></td><td>${pharmacyName}</td></tr>
<tr><td><strong>Fax Number:</strong></td><td>${faxNumber}</td></tr>
<tr><td><strong>Date:</strong></td><td>${new Date().toLocaleString()}</td></tr>
</table>
<p><em>NO ACTION REQUIRED - Please disregard this page.</em></p>
<hr/>
<p style="color:#666;font-size:12px;">DappleDoc - Telehealth Dermatology | www.dappledoc.com</p>
</body></html>`;
}

// POST: Send a verification fax
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { faxNumber, pharmacyName } = body;

    if (!faxNumber || !pharmacyName) {
      return NextResponse.json({ error: 'faxNumber and pharmacyName required' }, { status: 400 });
    }

    const cleanFax = faxNumber.replace(/\D/g, '');
    if (cleanFax.length !== 10 && cleanFax.length !== 11) {
      return NextResponse.json({ error: 'Invalid fax number format' }, { status: 400 });
    }
    const faxTo = cleanFax.length === 10 ? `+1${cleanFax}` : `+${cleanFax}`;

    checkDailyReset();

    if (todayCount >= DAILY_CAP) {
      return NextResponse.json({
        error: `Daily verification limit reached (${DAILY_CAP}/day). Try again tomorrow.`,
        remaining: 0
      }, { status: 429 });
    }

    if (await isFailedFax(cleanFax)) {
      return NextResponse.json({
        error: 'This fax number was previously tested and failed.',
        status: 'previously_failed'
      }, { status: 400 });
    }

    const existing = verificationLog.get(cleanFax);
    if (existing && existing.status === 'pending') {
      return NextResponse.json({
        error: 'Verification already pending. Check status.',
        status: 'pending',
        phaxioId: existing.phaxioId
      }, { status: 400 });
    }

    // Generate test fax content as an HTML file
    const faxHtml = generateFaxHtml(pharmacyName, faxNumber);
    const htmlBlob = new Blob([faxHtml], { type: 'text/html' });

    // Send via Phaxio
    const formData = new FormData();
    formData.append('to', faxTo);
    formData.append('file', htmlBlob, 'verification.html');

    const authHeader = 'Basic ' + Buffer.from(`${PHAXIO_API_KEY}:${PHAXIO_API_SECRET}`).toString('base64');

    const phaxioResponse = await fetch('https://api.phaxio.com/v2.1/faxes', {
      method: 'POST',
      headers: { 'Authorization': authHeader },
      body: formData,
    });

    const phaxioData = await phaxioResponse.json();

    if (!phaxioResponse.ok || !phaxioData.success) {
      return NextResponse.json({
        error: 'Failed to send verification fax',
        details: phaxioData.message || 'Unknown Phaxio error'
      }, { status: 500 });
    }

    const phaxioId = String(phaxioData.data?.id || '');

    // Track it
    todayCount++;
    verificationLog.set(cleanFax, {
      phaxioId,
      pharmacyName,
      sentAt: new Date().toISOString(),
      status: 'pending'
    });

    return NextResponse.json({
      status: 'sent',
      phaxioId,
      message: `Verification fax sent to ${faxNumber}. Check status in a few minutes.`,
      remaining: DAILY_CAP - todayCount,
    });

  } catch (error) {
    console.error('Fax verify error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// GET: Check status or get stats
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const phaxioId = searchParams.get('phaxioId');
  const action = searchParams.get('action');

  if (action === 'stats') {
    checkDailyReset();
    return NextResponse.json({
      todayCount,
      dailyCap: DAILY_CAP,
      remaining: DAILY_CAP - todayCount,
      totalVerifications: verificationLog.size,
      failedNumbers: failedFaxNumbers.size,
    });
  }

  if (!phaxioId) {
    return NextResponse.json({ error: 'phaxioId required' }, { status: 400 });
  }

  try {
    const authHeader = 'Basic ' + Buffer.from(`${PHAXIO_API_KEY}:${PHAXIO_API_SECRET}`).toString('base64');
    const phaxioResponse = await fetch(`https://api.phaxio.com/v2.1/faxes/${phaxioId}`, {
      headers: { 'Authorization': authHeader },
    });

    const phaxioData = await phaxioResponse.json();
    if (!phaxioResponse.ok) {
      return NextResponse.json({ error: 'Failed to check fax status' }, { status: 500 });
    }

    const faxStatus = phaxioData.data?.status;

    // Find the verification in our log
    let verification: { phaxioId: string; pharmacyName: string; sentAt: string; status: string } | undefined;
    let verifyFaxNumber = '';
    for (const [fax, v] of verificationLog.entries()) {
      if (v.phaxioId === phaxioId) {
        verification = v;
        verifyFaxNumber = fax;
        break;
      }
    }

    if (faxStatus === 'success') {
      if (verification) verification.status = 'success';
      return NextResponse.json({
        status: 'success',
        message: 'Fax delivered successfully! This is a verified working fax line.',
        faxNumber: verifyFaxNumber,
        pharmacyName: verification?.pharmacyName,
      });
    } else if (faxStatus === 'failure') {
      if (verification) verification.status = 'failed';
      if (verifyFaxNumber) await addFailedFax(verifyFaxNumber, verification?.pharmacyName || '');
      return NextResponse.json({
        status: 'failed',
        message: 'Fax delivery failed. This number may not be a working fax line.',
        faxNumber: verifyFaxNumber,
        pharmacyName: verification?.pharmacyName,
      });
    } else {
      return NextResponse.json({
        status: 'pending',
        phaxioStatus: faxStatus,
        message: 'Verification fax is still being processed. Check again in a minute.',
        faxNumber: verifyFaxNumber,
        pharmacyName: verification?.pharmacyName,
      });
    }
  } catch (error) {
    console.error('Fax status check error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
