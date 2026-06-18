export const BACKEND_URL = window.location.port === '5173'
  ? `${window.location.protocol}//${window.location.hostname}:5000`
  : window.location.origin;

export const UNDO_DEPTH = 50;
