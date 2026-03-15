'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';

interface PharmacyStats {
  totalPharmacies: number;
  zipCodes: number;
  lastLookupDate: string | null;
}

interface VerifyState {
  [faxNumber: string]: 'idle' | 'sending' | 'pending' | 'success' | 'failed' | 'previously_failed';
}

interface VerifyPhaxioIds {
  [faxNumber: string]: string;
}

export default function HomePage() {
  const [zipCode, setZipCode] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [stats, setStats] = useState<PharmacyStats>({
    totalPharmacies: 0,
    zipCodes: 0,
    lastLookupDate: null
  });
  const [currentSearchZip, setCurrentSearchZip] = useState('');
  const [verifyStates, setVerifyStates] = useState<VerifyState>({});
  const [verifyPhaxioIds, setVerifyPhaxioIds] = useState<VerifyPhaxioIds>({});
  const [verifyRemaining, setVerifyRemaining] = useState<number | null>(null);
  const [filterChain, setFilterChain] = useState<string>('all');
  const [filterVerified, setFilterVerified] = useState<string>('all');

  useEffect(() => {
    loadStats();
    loadVerifyStats();
  }, []);

  const loadStats = async () => {
    try {
      const response = await fetch('/api/pharmacy-db?action=stats');
      if (response.ok) {
        const data = await response.json();
        setStats(data);
      }
    } catch (error) {
      console.error('Error loading stats:', error);
    }
  };

  const loadVerifyStats = async () => {
    try {
      const response = await fetch('/api/fax-verify?action=stats');
      if (response.ok) {
        const data = await response.json();
        setVerifyRemaining(data.remaining);
      }
    } catch (error) {
      console.error('Error loading verify stats:', error);
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!zipCode.trim()) {
      setError('Please enter a zip code');
      return;
    }

    setLoading(true);
    setError('');
    setCurrentSearchZip(zipCode);
    setVerifyStates({});
    setVerifyPhaxioIds({});
    setFilterChain('all');
    setFilterVerified('all');
    
    try {
      const response = await fetch(`/api/pharmacy-lookup?zip=${zipCode}`);
      const data = await response.json();
      
      if (response.ok) {
        setSearchResults(data.results || []);
      } else {
        setError(data.error || 'Failed to search pharmacies');
        setSearchResults([]);
      }
    } catch {
      setError('Network error occurred');
      setSearchResults([]);
    } finally {
      setLoading(false);
    }
  };

  const verifyFax = async (pharmacy: any) => {
    const cleanFax = pharmacy.fax.replace(/\D/g, '');
    setVerifyStates(prev => ({ ...prev, [cleanFax]: 'sending' }));

    try {
      const response = await fetch('/api/fax-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          faxNumber: pharmacy.fax,
          pharmacyName: pharmacy.name,
          pharmacy
        })
      });

      const data = await response.json();

      if (response.ok) {
        setVerifyStates(prev => ({ ...prev, [cleanFax]: 'pending' }));
        setVerifyPhaxioIds(prev => ({ ...prev, [cleanFax]: data.phaxioId }));
        setVerifyRemaining(data.remaining);
      } else {
        if (data.status === 'previously_failed') {
          setVerifyStates(prev => ({ ...prev, [cleanFax]: 'previously_failed' }));
        } else if (data.status === 'already_verified') {
          setVerifyStates(prev => ({ ...prev, [cleanFax]: 'success' }));
        } else {
          setVerifyStates(prev => ({ ...prev, [cleanFax]: 'idle' }));
          alert(data.error || 'Failed to send verification fax');
        }
      }
    } catch {
      setVerifyStates(prev => ({ ...prev, [cleanFax]: 'idle' }));
      alert('Error sending verification fax');
    }
  };

  const checkVerifyStatus = async (faxNumber: string) => {
    const cleanFax = faxNumber.replace(/\D/g, '');
    const phaxioId = verifyPhaxioIds[cleanFax];
    if (!phaxioId) return;

    try {
      const response = await fetch(`/api/fax-verify?phaxioId=${phaxioId}`);
      const data = await response.json();

      if (data.status === 'success') {
        setVerifyStates(prev => ({ ...prev, [cleanFax]: 'success' }));
        // Update confidence in DB via save endpoint
        const pharmacy = searchResults.find(p => p.fax?.replace(/\D/g, '') === cleanFax);
        if (pharmacy) {
          await fetch('/api/pharmacy-save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...pharmacy, confidence: 0.99, source: 'fax_verified', verifiedAt: new Date().toISOString() })
          });
        }
        setSearchResults(results =>
          results.map(p =>
            p.fax?.replace(/\D/g, '') === cleanFax
              ? { ...p, confidence: 0.99, verifiedAt: new Date().toISOString() }
              : p
          )
        );
      } else if (data.status === 'failed') {
        setVerifyStates(prev => ({ ...prev, [cleanFax]: 'failed' }));
      }
    } catch {
      console.error('Error checking verify status');
    }
  };

  const getConfidenceBadge = (confidence: number, verifiedAt: string | null) => {
    if (verifiedAt || confidence >= 0.95) return 'confidence-badge confidence-high';
    if (confidence >= 0.6) return 'confidence-badge confidence-medium';
    return 'confidence-badge confidence-low';
  };

  const getConfidenceText = (confidence: number, fax: string | null, verifiedAt: string | null) => {
    if (confidence >= 0.99) return '✓ Fax Verified';
    if (verifiedAt || confidence >= 0.95) return '✓ Verified (Walgreens)';
    if (confidence >= 0.6 && !fax) return 'No Fax Found';
    return 'Unverified';
  };

  const renderVerifyButton = (pharmacy: any) => {
    if (!pharmacy.fax) return null;
    if (pharmacy.confidence >= 0.95 || pharmacy.verifiedAt) return null;
    
    const cleanFax = pharmacy.fax.replace(/\D/g, '');
    const state = verifyStates[cleanFax] || 'idle';

    switch (state) {
      case 'sending':
        return <span className="text-sm text-gray-500">Sending test fax...</span>;
      case 'pending':
        return (
          <button
            onClick={() => checkVerifyStatus(pharmacy.fax)}
            className="px-3 py-1 bg-yellow-100 text-yellow-800 rounded text-sm font-medium hover:bg-yellow-200"
          >
            ⏳ Check Status
          </button>
        );
      case 'success':
        return <span className="px-3 py-1 bg-green-100 text-green-800 rounded-full text-sm font-medium">✓ Fax Verified</span>;
      case 'failed':
        return <span className="px-3 py-1 bg-red-100 text-red-800 rounded-full text-sm font-medium">✗ Bad Fax Number</span>;
      case 'previously_failed':
        return <span className="px-3 py-1 bg-red-50 text-red-600 rounded-full text-sm font-medium">Previously Failed</span>;
      default:
        return (
          <button
            onClick={() => verifyFax(pharmacy)}
            className="px-3 py-1 border border-[#00509A] text-[#00509A] rounded text-sm font-medium hover:bg-blue-50"
            title="Send a test fax to verify this number works"
          >
            📠 Verify Fax
          </button>
        );
    }
  };

  // Apply filters
  const filteredResults = searchResults.filter(p => {
    if (filterChain !== 'all' && p.chain !== filterChain) return false;
    if (filterVerified === 'verified' && !p.verifiedAt && p.confidence < 0.95) return false;
    if (filterVerified === 'unverified' && (p.verifiedAt || p.confidence >= 0.95)) return false;
    return true;
  });

  // Get unique chains from results for filter
  const chains = [...new Set(searchResults.map(p => p.chain).filter(Boolean))].sort();

  return (
    <div className="space-y-8">
      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        <div className="dappledoc-card">
          <div className="text-2xl font-bold text-dappledoc-heading">{stats.totalPharmacies.toLocaleString()}</div>
          <div className="text-gray-600">Verified Pharmacies</div>
        </div>
        <div className="dappledoc-card">
          <div className="text-2xl font-bold text-dappledoc-heading">{stats.zipCodes}</div>
          <div className="text-gray-600">Zip Codes Covered</div>
        </div>
        <div className="dappledoc-card">
          <div className="text-2xl font-bold text-dappledoc-heading">
            {stats.lastLookupDate ? new Date(stats.lastLookupDate).toLocaleDateString() : 'N/A'}
          </div>
          <div className="text-gray-600">Last Updated</div>
        </div>
        <div className="dappledoc-card">
          <div className="text-2xl font-bold text-dappledoc-heading">
            {verifyRemaining !== null ? verifyRemaining : '—'}
          </div>
          <div className="text-gray-600">Fax Verifications Left Today</div>
        </div>
      </div>

      {/* Quick Search */}
      <div className="dappledoc-card">
        <h2 className="text-xl font-semibold text-dappledoc-heading mb-4">Pharmacy Search</h2>
        <form onSubmit={handleSearch} className="flex gap-4">
          <div className="flex-1">
            <input
              type="text"
              placeholder="Enter ZIP code (e.g., 60076)"
              value={zipCode}
              onChange={(e) => setZipCode(e.target.value)}
              className="w-full"
              maxLength={5}
              pattern="[0-9]{5}"
            />
          </div>
          <button type="submit" disabled={loading} className="dappledoc-btn">
            {loading ? 'Searching...' : 'Search'}
          </button>
        </form>
        {error && (
          <div className="mt-4 text-red-600 bg-red-50 border border-red-200 rounded p-3">{error}</div>
        )}
      </div>

      {/* Search Results */}
      {currentSearchZip && (
        <div className="dappledoc-card">
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-4 gap-3">
            <h2 className="text-xl font-semibold text-dappledoc-heading">
              Results for {currentSearchZip} ({filteredResults.length} shown)
            </h2>
            <div className="flex gap-3">
              <select
                value={filterChain}
                onChange={(e) => setFilterChain(e.target.value)}
                className="text-sm border rounded px-2 py-1"
              >
                <option value="all">All Chains</option>
                {chains.map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <select
                value={filterVerified}
                onChange={(e) => setFilterVerified(e.target.value)}
                className="text-sm border rounded px-2 py-1"
              >
                <option value="all">All Status</option>
                <option value="verified">Verified Only</option>
                <option value="unverified">Unverified Only</option>
              </select>
            </div>
          </div>

          {filteredResults.length === 0 && !loading ? (
            <div className="text-center py-8 text-gray-500">No pharmacies found matching your criteria.</div>
          ) : (
            <div className="space-y-4">
              {filteredResults.map((pharmacy) => (
                <div key={pharmacy.id} className={`border rounded-lg p-4 ${
                  pharmacy.verifiedAt || pharmacy.confidence >= 0.95
                    ? 'border-green-200 bg-green-50/30'
                    : 'border-gray-200 bg-gray-50'
                }`}>
                  <div className="flex justify-between items-start">
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        <h3 className="font-semibold text-dappledoc-heading">{pharmacy.name}</h3>
                        {pharmacy.chain && (
                          <span className="text-xs px-2 py-0.5 bg-gray-200 text-gray-700 rounded-full">
                            {pharmacy.chain}
                          </span>
                        )}
                        {pharmacy.distance !== undefined && (
                          <span className="text-xs text-gray-500">{pharmacy.distance} mi</span>
                        )}
                      </div>
                      <p className="text-gray-600 mt-1 text-sm">{pharmacy.address}</p>
                      <div className="mt-2 flex flex-wrap gap-3 text-sm">
                        {pharmacy.phone && <span>📞 {pharmacy.phone}</span>}
                        {pharmacy.fax && <span className="font-medium">📠 {pharmacy.fax}</span>}
                        {!pharmacy.fax && <span className="text-gray-400 italic">No fax number</span>}
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-2 ml-4">
                      <span className={getConfidenceBadge(pharmacy.confidence, pharmacy.verifiedAt)}>
                        {getConfidenceText(pharmacy.confidence, pharmacy.fax, pharmacy.verifiedAt)}
                      </span>
                      {renderVerifyButton(pharmacy)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Quick Links */}
      <div className="dappledoc-card">
        <h2 className="text-xl font-semibold text-dappledoc-heading mb-4">Quick Actions</h2>
        <div className="flex gap-6">
          <Link href="/directory" className="dappledoc-link">📋 View Full Directory →</Link>
          <a href="/api/pharmacy-db?action=export" className="dappledoc-link">📊 Export as CSV →</a>
        </div>
      </div>
    </div>
  );
}
