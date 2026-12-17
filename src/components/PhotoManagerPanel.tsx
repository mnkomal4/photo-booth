import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Download,
  Edit3,
  FolderInput,
  ImagePlus,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { usePlatform } from '../context/PlatformContext';
import { apiRequest, formatBytes } from '../lib/api';
import type { EventPhoto, WeddingEvent } from '../types/platform';

interface PhotoManagerPanelProps {
  events: WeddingEvent[];
  isAdmin: boolean;
  onRefreshEvents: () => Promise<void>;
}

export function PhotoManagerPanel({ events, isAdmin, onRefreshEvents }: PhotoManagerPanelProps) {
  const { authToken } = usePlatform();

  const [photos, setPhotos] = useState<EventPhoto[]>([]);
  const [loading, setLoading] = useState(false);
  const [eventFilter, setEventFilter] = useState('');
  const [aiStatusFilter, setAiStatusFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [showDeletedBin, setShowDeletedBin] = useState(false);

  const [uploadEventId, setUploadEventId] = useState(events[0]?.id || '');
  const [uploading, setUploading] = useState(false);
  const [uploadProgressText, setUploadProgressText] = useState<string | null>(null);
  const [failedUploads, setFailedUploads] = useState<File[]>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [editingPhoto, setEditingPhoto] = useState<EventPhoto | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editFilename, setEditFilename] = useState('');
  const [editEventId, setEditEventId] = useState('');
  const [editWatermark, setEditWatermark] = useState(false);

  useEffect(() => {
    if (!uploadEventId && events[0]?.id) setUploadEventId(events[0].id);
  }, [events, uploadEventId]);

  const fetchPhotos = useCallback(async () => {
    if (!authToken) return;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (eventFilter) params.set('eventId', eventFilter);
      if (aiStatusFilter) params.set('aiStatus', aiStatusFilter);
      if (searchQuery.trim()) params.set('search', searchQuery.trim());
      if (showDeletedBin && isAdmin) params.set('includeDeleted', 'true');

      const res = await apiRequest<{ photos: EventPhoto[] }>(`/api/photos?${params.toString()}`, {
        token: authToken,
      });
      setPhotos(res.photos ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load photographs.');
    } finally {
      setLoading(false);
    }
  }, [authToken, eventFilter, aiStatusFilter, searchQuery, showDeletedBin, isAdmin]);

  useEffect(() => {
    void fetchPhotos();
  }, [fetchPhotos]);

  const uploadBatch = async (files: File[]) => {
    if (!authToken || !uploadEventId || files.length === 0) return;
    setUploading(true);
    setError(null);
    setFailedUploads([]);

    const CHUNK_SIZE = 6;
    let uploadedTotal = 0;
    const retryQueue: File[] = [];

    for (let i = 0; i < files.length; i += CHUNK_SIZE) {
      const chunk = files.slice(i, i + CHUNK_SIZE);
      setUploadProgressText(`Uploading ${Math.min(i + chunk.length, files.length)} of ${files.length} photographs...`);
      const formData = new FormData();
      chunk.forEach((f) => formData.append('photos', f));

      try {
        const res = await apiRequest<{ uploaded: EventPhoto[]; failed: Array<{ filename: string }> }>(
          `/api/events/${uploadEventId}/photos`,
          { method: 'POST', token: authToken, formData }
        );
        uploadedTotal += res.uploaded.length;
        if (res.failed?.length) {
          const failedNames = new Set(res.failed.map((f) => f.filename));
          chunk.forEach((f) => {
            if (failedNames.has(f.name)) retryQueue.push(f);
          });
        }
      } catch {
        retryQueue.push(...chunk);
      }
    }

    setUploading(false);
    setUploadProgressText(null);
    setFailedUploads(retryQueue);
    setStatusMessage(
      `Uploaded ${uploadedTotal} photograph(s) to Supabase Storage. Background AI face indexing started.`
    );
    await Promise.all([fetchPhotos(), onRefreshEvents()]);
  };

  const handleFileSelection = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files ? Array.from(e.target.files) : [];
    if (fileList.length > 0) {
      void uploadBatch(fileList);
    }
    e.target.value = '';
  };

  const openEditModal = (photo: EventPhoto) => {
    setEditingPhoto(photo);
    setEditTitle(photo.display_title || '');
    setEditFilename(photo.original_filename);
    setEditEventId(photo.event_id);
    setEditWatermark(photo.watermark_enabled);
  };

  const savePhotoEdit = async () => {
    if (!editingPhoto || !authToken) return;
    try {
      await apiRequest(`/api/photos/${editingPhoto.id}`, {
        method: 'PATCH',
        token: authToken,
        body: {
          display_title: editTitle,
          original_filename: editFilename,
          watermark_enabled: editWatermark,
          ...(isAdmin ? { event_id: editEventId } : {}),
        },
      });
      setEditingPhoto(null);
      setStatusMessage('Photograph metadata updated.');
      await fetchPhotos();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save edits.');
    }
  };

  const replacePhotoFile = async (photoId: string, file: File) => {
    if (!authToken) return;
    setError(null);
    const formData = new FormData();
    formData.append('photo', file);
    try {
      await apiRequest(`/api/photos/${photoId}/replace`, {
        method: 'PUT',
        token: authToken,
        formData,
      });
      setStatusMessage('Photograph replaced and queued for fresh AI face indexing.');
      await fetchPhotos();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to replace photograph.');
    }
  };

  const deleteSingle = async (photoId: string, permanent = false) => {
    if (!authToken) return;
    try {
      const res = await apiRequest<{ mode: string }>(`/api/photos/${photoId}?permanent=${permanent}`, {
        method: 'DELETE',
        token: authToken,
      });
      setStatusMessage(
        res.mode === 'soft'
          ? 'Photograph moved to recovery bin and removed from guest AI searches.'
          : 'Photograph permanently removed from database, storage, and AI index.'
      );
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(photoId);
        return next;
      });
      await Promise.all([fetchPhotos(), onRefreshEvents()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const deleteSelected = async (permanent = false) => {
    if (!authToken || selectedIds.size === 0) return;
    try {
      const res = await apiRequest<{ count: number; mode: string }>('/api/photos/bulk-delete', {
        method: 'POST',
        token: authToken,
        body: { photoIds: Array.from(selectedIds), permanent },
      });
      setSelectedIds(new Set());
      setStatusMessage(
        `${res.count} photograph(s) ${
          res.mode === 'soft' ? 'moved to recovery bin' : 'permanently erased from storage and AI index'
        }.`
      );
      await Promise.all([fetchPhotos(), onRefreshEvents()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk delete failed.');
    }
  };

  const recoverPhoto = async (photoId: string) => {
    if (!authToken) return;
    try {
      await apiRequest(`/api/photos/${photoId}/recover`, { method: 'POST', token: authToken });
      setStatusMessage('Photograph recovered and queued for AI face indexing.');
      await Promise.all([fetchPhotos(), onRefreshEvents()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Recovery failed.');
    }
  };

  const downloadOriginal = async (photo: EventPhoto) => {
    if (!authToken) return;
    try {
      const res = await apiRequest<{ url: string; filename: string }>(`/api/photos/${photo.id}/download`, {
        token: authToken,
      });
      const a = document.createElement('a');
      a.href = res.url;
      a.download = res.filename;
      a.click();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate download link.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Bulk Upload Bar */}
      <div className="bg-white border border-[#E5E0D8] rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <select
            value={uploadEventId}
            onChange={(e) => setUploadEventId(e.target.value)}
            className="px-3.5 py-2.5 text-xs font-medium rounded-lg border border-[#D8D2C8] bg-[#FCFBFA] min-w-[220px]"
          >
            {events.length === 0 && <option value="">Create an event first</option>}
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                Upload to: {ev.title}
              </option>
            ))}
          </select>

          <label
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg text-white bg-[#0D1526] hover:bg-[#19253F] transition-colors whitespace-nowrap ${
              !uploadEventId || uploading ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
            }`}
          >
            {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImagePlus className="w-3.5 h-3.5" />}
            {uploading ? uploadProgressText || 'Uploading...' : 'Bulk Upload Photographs'}
            <input
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileSelection}
              className="hidden"
              disabled={!uploadEventId || uploading}
            />
          </label>

          {failedUploads.length > 0 && (
            <button
              type="button"
              onClick={() => void uploadBatch(failedUploads)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-amber-300 bg-amber-50 text-amber-900 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry {failedUploads.length} Failed
            </button>
          )}
        </div>

        {isAdmin && (
          <div className="flex items-center gap-1 p-1 bg-[#F0ECE4] rounded-lg shrink-0">
            <button
              type="button"
              onClick={() => {
                setShowDeletedBin(false);
                setSelectedIds(new Set());
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                !showDeletedBin ? 'bg-white text-[#0D1526] shadow-xs' : 'text-[#4A5366]'
              }`}
            >
              Active Library
            </button>
            <button
              type="button"
              onClick={() => {
                setShowDeletedBin(true);
                setSelectedIds(new Set());
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                showDeletedBin ? 'bg-white text-[#0D1526] shadow-xs' : 'text-[#4A5366]'
              }`}
            >
              Recovery Bin
            </button>
          </div>
        )}
      </div>

      {/* Filters & Bulk Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search filename or title..."
              className="pl-8 pr-3 py-2 text-xs rounded-lg border border-[#D8D2C8] bg-white w-56"
            />
          </div>

          <select
            value={eventFilter}
            onChange={(e) => setEventFilter(e.target.value)}
            className="px-3 py-2 text-xs rounded-lg border border-[#D8D2C8] bg-white"
          >
            <option value="">All Events</option>
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.title}
              </option>
            ))}
          </select>

          <select
            value={aiStatusFilter}
            onChange={(e) => setAiStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs rounded-lg border border-[#D8D2C8] bg-white"
          >
            <option value="">All AI Statuses</option>
            <option value="indexed">Indexed</option>
            <option value="pending">Pending</option>
            <option value="processing">Processing</option>
            <option value="no_faces">No Faces</option>
            <option value="failed">Failed</option>
          </select>

          <button
            type="button"
            onClick={() => void fetchPhotos()}
            className="p-2 rounded-lg border border-[#D8D2C8] bg-white text-[#0D1526] hover:bg-[#F6F4F0] cursor-pointer"
            aria-label="Refresh photos"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {selectedIds.size > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-[#4A5366]">{selectedIds.size} selected</span>
            <button
              type="button"
              onClick={() => void deleteSelected(showDeletedBin)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 text-white hover:bg-rose-700 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {showDeletedBin ? 'Permanently Erase Selected' : 'Delete Selected'}
            </button>
          </div>
        )}
      </div>

      {statusMessage && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between">
          <span>{statusMessage}</span>
          <button type="button" onClick={() => setStatusMessage(null)} className="underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>
      )}

      {/* Photo Grid */}
      {loading && photos.length === 0 ? (
        <div className="py-16 text-center text-xs text-[#6B7280]">Loading wedding photographs...</div>
      ) : photos.length === 0 ? (
        <div className="bg-white border border-[#E5E0D8] rounded-xl p-12 text-center">
          <Upload className="w-7 h-7 mx-auto text-[#9C7F54] mb-2" />
          <p className="text-sm font-semibold text-[#0D1526]">
            {showDeletedBin ? 'Recovery bin is empty' : 'No photographs match your current filter'}
          </p>
          <p className="text-xs text-[#6B7280] mt-1">
            {showDeletedBin
              ? 'Deleted photographs appear here during your configured backup recovery window.'
              : 'Select a wedding event above and bulk upload high-resolution images to begin AI face indexing.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
          {photos.map((photo) => {
            const isSelected = selectedIds.has(photo.id);
            return (
              <div
                key={photo.id}
                className={`bg-white border rounded-xl overflow-hidden flex flex-col ${
                  isSelected ? 'border-[#0D1526] ring-1 ring-[#0D1526]' : 'border-[#E5E0D8]'
                }`}
              >
                <div className="relative aspect-[4/3] bg-[#ECE8E0] overflow-hidden">
                  {photo.signedUrl ? (
                    <img
                      src={photo.signedUrl}
                      alt={photo.display_title || photo.original_filename}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xs text-[#6B7280]">
                      Preview unavailable
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      setSelectedIds((prev) => {
                        const next = new Set(prev);
                        if (next.has(photo.id)) next.delete(photo.id);
                        else next.add(photo.id);
                        return next;
                      })
                    }
                    className={`absolute top-2.5 left-2.5 w-6 h-6 rounded border flex items-center justify-center cursor-pointer ${
                      isSelected ? 'bg-[#0D1526] border-[#0D1526] text-white' : 'bg-white/90 border-black/20 text-transparent'
                    }`}
                    aria-label="Select photo"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-[#0D1526] truncate">
                      {photo.display_title || photo.original_filename}
                    </p>
                    <p className="text-[11px] text-[#6B7280] mt-0.5 truncate">
                      {photo.events?.title || 'Event'} · {formatBytes(photo.file_size_bytes)} ·{' '}
                      {photo.created_at.slice(0, 10)}
                    </p>
                    <p className="text-[11px] font-mono-tabular mt-1 text-[#3E4758]">
                      AI: <span className="capitalize font-semibold">{photo.ai_status.replace('_', ' ')}</span>
                      {photo.ai_faces_detected > 0 ? ` · ${photo.ai_faces_detected} faces` : ''}
                      {photo.watermark_enabled ? ' · Watermark On' : ''}
                    </p>
                    {photo.ai_error_message && (
                      <p className="text-[11px] text-rose-700 mt-1 line-clamp-2">{photo.ai_error_message}</p>
                    )}
                  </div>

                  {showDeletedBin ? (
                    <div className="flex items-center gap-2 pt-2 border-t border-[#F0ECE4]">
                      <button
                        type="button"
                        onClick={() => void recoverPhoto(photo.id)}
                        className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 text-xs font-semibold rounded-md bg-emerald-700 text-white hover:bg-emerald-800 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Recover
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteSingle(photo.id, true)}
                        className="px-2.5 py-1.5 text-xs font-semibold rounded-md border border-rose-200 text-rose-700 hover:bg-rose-50 cursor-pointer"
                      >
                        Erase
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-1 pt-2 border-t border-[#F0ECE4]">
                      <button
                        type="button"
                        onClick={() => openEditModal(photo)}
                        className="p-1.5 rounded hover:bg-[#F6F4F0] text-[#3E4758] cursor-pointer"
                        title="Edit metadata / move / watermark"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>

                      <label
                        className="p-1.5 rounded hover:bg-[#F6F4F0] text-[#3E4758] cursor-pointer"
                        title="Replace image and re-index AI"
                      >
                        <FolderInput className="w-3.5 h-3.5" />
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void replacePhotoFile(photo.id, f);
                            e.target.value = '';
                          }}
                        />
                      </label>

                      <button
                        type="button"
                        onClick={() => void downloadOriginal(photo)}
                        className="p-1.5 rounded hover:bg-[#F6F4F0] text-[#3E4758] cursor-pointer"
                        title="Download original high-res"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => void deleteSingle(photo.id, false)}
                        className="p-1.5 rounded hover:bg-rose-50 text-rose-700 cursor-pointer"
                        title="Delete photograph"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Edit / Rename / Move / Watermark Modal */}
      {editingPhoto && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl border border-[#E5E0D8] max-w-md w-full p-6 space-y-4">
            <h3 className="font-editorial text-2xl font-semibold text-[#0D1526]">Edit Photograph Details</h3>

            <div>
              <label className="block text-xs font-medium text-[#3E4758] mb-1">Display Title</label>
              <input
                type="text"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#D8D2C8]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#3E4758] mb-1">Filename</label>
              <input
                type="text"
                value={editFilename}
                onChange={(e) => setEditFilename(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#D8D2C8]"
              />
            </div>

            {isAdmin && (
              <div>
                <label className="block text-xs font-medium text-[#3E4758] mb-1">Move to Event Gallery</label>
                <select
                  value={editEventId}
                  onChange={(e) => setEditEventId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[#D8D2C8]"
                >
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.title}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <label className="flex items-center gap-2 text-xs text-[#3E4758] cursor-pointer">
              <input
                type="checkbox"
                checked={editWatermark}
                onChange={(e) => setEditWatermark(e.target.checked)}
                className="accent-[#0D1526]"
              />
              Enable studio watermark on guest gallery preview
            </label>

            <div className="flex justify-end gap-2 pt-3 border-t border-[#F0ECE4]">
              <button
                type="button"
                onClick={() => setEditingPhoto(null)}
                className="px-4 py-2 text-xs font-semibold rounded-lg border border-[#E5E0D8] text-[#4A5366] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void savePhotoEdit()}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#0D1526] text-white cursor-pointer"
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
