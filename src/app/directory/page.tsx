'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';

interface Pharmacy {
  id: string;
  name: string;
  address: string;
  zip: string;
  phone?: string;
  fax?: string;
  lat?: number;
  lng?: number;
  confidence: number;
  source: string;
  verifiedAt?: string;
  addedAt: string;
}

export default function DirectoryPage() {
  const [pharmacies, setPharmacies] = useState<Pharmacy[]>([]);
  const [filteredPharmacies, setFilteredPharmacies] = useState<Pharmacy[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [zipFilter, setZipFilter] = useState('');
  const [sortBy, setSortBy] = useState<'name' | 'zip' | 'confidence' | 'addedAt'>('name');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [showAddModal, setShowAddModal] = useState(false);
  const [newPharmacy, setNewPharmacy] = useState({
    name: '',
    address: '',
    zip: '',
    phone: '',
    fax: ''
  });

  useEffect(() => {
    loadPharmacies();
  }, []);

  useEffect(() => {
    filterAndSortPharmacies();
  }, [pharmacies, zipFilter, sortBy, sortOrder]);

  const loadPharmacies = async () => {
    try {
      setLoading(true);
      const response = await fetch('/api/pharmacy-db');
      if (response.ok) {
        const data = await response.json();
        setPharmacies(data);
      } else {
        setError('Failed to load pharmacies');
      }
    } catch (error) {
      setError('Network error occurred');
    } finally {
      setLoading(false);
    }
  };

  const filterAndSortPharmacies = () => {
    let filtered = [...pharmacies];

    // Apply zip filter
    if (zipFilter) {
      filtered = filtered.filter(p => p.zip.includes(zipFilter));
    }

    // Apply sort
    filtered.sort((a, b) => {
      let compareValue = 0;
      
      switch (sortBy) {
        case 'name':
          compareValue = a.name.localeCompare(b.name);
          break;
        case 'zip':
          compareValue = a.zip.localeCompare(b.zip);
          break;
        case 'confidence':
          compareValue = a.confidence - b.confidence;
          break;
        case 'addedAt':
          compareValue = new Date(a.addedAt).getTime() - new Date(b.addedAt).getTime();
          break;
      }
      
      return sortOrder === 'asc' ? compareValue : -compareValue;
    });

    setFilteredPharmacies(filtered);
  };

  const deletePharmacy = async (id: string) => {
    if (!confirm('Are you sure you want to delete this pharmacy?')) return;
    
    try {
      const response = await fetch(`/api/pharmacy-db?id=${id}`, {
        method: 'DELETE'
      });
      
      if (response.ok) {
        setPharmacies(prev => prev.filter(p => p.id !== id));
      } else {
        alert('Failed to delete pharmacy');
      }
    } catch (error) {
      alert('Error deleting pharmacy');
    }
  };

  const addPharmacy = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!newPharmacy.name.trim() || !newPharmacy.address.trim() || !newPharmacy.zip.trim()) {
      alert('Name, address, and ZIP are required');
      return;
    }

    try {
      const response = await fetch('/api/pharmacy-db', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newPharmacy)
      });

      if (response.ok) {
        await loadPharmacies(); // Reload the list
        setShowAddModal(false);
        setNewPharmacy({ name: '', address: '', zip: '', phone: '', fax: '' });
      } else {
        alert('Failed to add pharmacy');
      }
    } catch (error) {
      alert('Error adding pharmacy');
    }
  };

  const handleSort = (field: typeof sortBy) => {
    if (sortBy === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortBy(field);
      setSortOrder('asc');
    }
  };

  const getConfidenceBadge = (confidence: number) => {
    if (confidence >= 0.9) return 'confidence-badge confidence-high';
    if (confidence >= 0.6) return 'confidence-badge confidence-medium';
    return 'confidence-badge confidence-low';
  };

  const getConfidenceText = (confidence: number, fax?: string | null) => {
    if (confidence >= 0.9) return 'Fax Verified';
    if (confidence >= 0.6 && !fax) return 'No Fax Found';
    if (confidence >= 0.6) return 'Medium';
    return 'Low';
  };

  if (loading) {
    return (
      <div className="text-center py-8">
        <div className="loading text-4xl">⏳</div>
        <p className="mt-2 text-gray-600">Loading directory...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-bold text-dappledoc-heading">Pharmacy Directory</h1>
          <p className="text-gray-600 mt-1">
            {filteredPharmacies.length} of {pharmacies.length} pharmacies
          </p>
        </div>
        <div className="flex gap-3">
          <Link href="/" className="px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50">
            ← Back to Home
          </Link>
          <button
            onClick={() => setShowAddModal(true)}
            className="dappledoc-btn"
          >
            + Add Pharmacy
          </button>
        </div>
      </div>

      {/* Error Display */}
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-600 rounded-lg p-4">
          {error}
        </div>
      )}

      {/* Filters and Actions */}
      <div className="dappledoc-card">
        <div className="flex flex-col md:flex-row gap-4 items-end">
          <div className="flex-1">
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Filter by ZIP Code
            </label>
            <input
              type="text"
              placeholder="Enter ZIP code..."
              value={zipFilter}
              onChange={(e) => setZipFilter(e.target.value)}
              className="w-full md:w-64"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Sort by
            </label>
            <select
              value={`${sortBy}-${sortOrder}`}
              onChange={(e) => {
                const [field, order] = e.target.value.split('-');
                setSortBy(field as typeof sortBy);
                setSortOrder(order as typeof sortOrder);
              }}
              className="w-full md:w-48"
            >
              <option value="name-asc">Name (A-Z)</option>
              <option value="name-desc">Name (Z-A)</option>
              <option value="zip-asc">ZIP (Low-High)</option>
              <option value="zip-desc">ZIP (High-Low)</option>
              <option value="confidence-desc">Confidence (High-Low)</option>
              <option value="confidence-asc">Confidence (Low-High)</option>
              <option value="addedAt-desc">Date Added (Newest)</option>
              <option value="addedAt-asc">Date Added (Oldest)</option>
            </select>
          </div>
          <div>
            <a
              href="/api/pharmacy-db?action=export"
              className="dappledoc-btn inline-block text-center"
            >
              📊 Export CSV
            </a>
          </div>
        </div>
      </div>

      {/* Pharmacy Table */}
      <div className="dappledoc-card overflow-x-auto">
        {filteredPharmacies.length === 0 ? (
          <div className="text-center py-8 text-gray-500">
            {zipFilter ? 'No pharmacies found matching the filter.' : 'No pharmacies in directory yet.'}
          </div>
        ) : (
          <table className="w-full">
            <thead>
              <tr>
                <th className="cursor-pointer hover:bg-gray-100" onClick={() => handleSort('name')}>
                  Name {sortBy === 'name' && (sortOrder === 'asc' ? '↑' : '↓')}
                </th>
                <th>Address</th>
                <th className="cursor-pointer hover:bg-gray-100" onClick={() => handleSort('zip')}>
                  ZIP {sortBy === 'zip' && (sortOrder === 'asc' ? '↑' : '↓')}
                </th>
                <th>Phone</th>
                <th>Fax</th>
                <th className="cursor-pointer hover:bg-gray-100" onClick={() => handleSort('confidence')}>
                  Confidence {sortBy === 'confidence' && (sortOrder === 'asc' ? '↑' : '↓')}
                </th>
                <th className="cursor-pointer hover:bg-gray-100" onClick={() => handleSort('addedAt')}>
                  Added {sortBy === 'addedAt' && (sortOrder === 'asc' ? '↑' : '↓')}
                </th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredPharmacies.map((pharmacy) => (
                <tr key={pharmacy.id}>
                  <td className="font-medium">{pharmacy.name}</td>
                  <td className="text-gray-600">{pharmacy.address}</td>
                  <td>{pharmacy.zip}</td>
                  <td className="text-blue-600">{pharmacy.phone || '-'}</td>
                  <td className="text-blue-600">{pharmacy.fax || '-'}</td>
                  <td>
                    <span className={getConfidenceBadge(pharmacy.confidence)}>
                      {getConfidenceText(pharmacy.confidence, pharmacy.fax)}
                    </span>
                  </td>
                  <td className="text-gray-500 text-sm">
                    {new Date(pharmacy.addedAt).toLocaleDateString()}
                  </td>
                  <td>
                    <button
                      onClick={() => deletePharmacy(pharmacy.id)}
                      className="text-red-600 hover:text-red-800 text-sm font-medium"
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Add Pharmacy Modal */}
      {showAddModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 w-full max-w-md mx-4">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-semibold text-dappledoc-heading">Add New Pharmacy</h3>
              <button
                onClick={() => setShowAddModal(false)}
                className="text-gray-500 hover:text-gray-700"
              >
                ✕
              </button>
            </div>
            <form onSubmit={addPharmacy} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Name *
                </label>
                <input
                  type="text"
                  value={newPharmacy.name}
                  onChange={(e) => setNewPharmacy(prev => ({...prev, name: e.target.value}))}
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Address *
                </label>
                <input
                  type="text"
                  value={newPharmacy.address}
                  onChange={(e) => setNewPharmacy(prev => ({...prev, address: e.target.value}))}
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  ZIP Code *
                </label>
                <input
                  type="text"
                  maxLength={5}
                  pattern="[0-9]{5}"
                  value={newPharmacy.zip}
                  onChange={(e) => setNewPharmacy(prev => ({...prev, zip: e.target.value}))}
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Phone
                </label>
                <input
                  type="tel"
                  value={newPharmacy.phone}
                  onChange={(e) => setNewPharmacy(prev => ({...prev, phone: e.target.value}))}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Fax
                </label>
                <input
                  type="tel"
                  value={newPharmacy.fax}
                  onChange={(e) => setNewPharmacy(prev => ({...prev, fax: e.target.value}))}
                />
              </div>
              <div className="flex gap-3 pt-4">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="flex-1 px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 dappledoc-btn"
                >
                  Add Pharmacy
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}