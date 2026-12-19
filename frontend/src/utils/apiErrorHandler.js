import toast from 'react-hot-toast';

/**
 * Displays a deduplicated error toast so parallel failed API calls
 * on pages like Dashboard or Reports show only one clean alert.
 */
export function notifyApiError(err, context = 'API', customMessage) {
  const msg = err?.message || 'Unable to reach server.';
  console.warn(`[${context}] Request failed:`, msg);

  const isConnectionError =
    err?.status === 0 ||
    err?.status === 503 ||
    err?.code === 'CONNECTION_REFUSED' ||
    msg.toLowerCase().includes('cannot connect to backend');

  const displayMsg =
    customMessage ||
    (isConnectionError
      ? 'Cannot connect to backend server. Please ensure backend and MySQL are running.'
      : msg || 'Failed to load/save data from server.');

  toast.error(displayMsg, { id: 'api-sync-error' });
}
