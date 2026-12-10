// In-memory hand-off between the scan screen and the task screen.
// { photo: Blob, photoUrl: string, spots: [], result: {...}, progress: {...} } or null
export const session = { current: null };

export function startSession(photo, spots, result) {
  endSession();
  session.current = { photo, photoUrl: URL.createObjectURL(photo), spots, result, progress: null };
}

export function endSession() {
  if (session.current) URL.revokeObjectURL(session.current.photoUrl);
  session.current = null;
}
