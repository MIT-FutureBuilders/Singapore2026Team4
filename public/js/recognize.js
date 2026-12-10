// Client for POST /api/recognize-storage. Returns the AI's suggestions, or throws an
// Error with a user-facing message. The caller keeps manual input as a fallback.
export async function recognizeStorage(photoBlob) {
  const dataUrl = await blobToDataUrl(photoBlob);
  let res;
  try {
    res = await fetch('/api/recognize-storage', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ image: dataUrl }),
    });
  } catch {
    throw new Error("Couldn't reach the local AI. Check that the server is running, or fill in the fields by hand.");
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    // handled below
  }
  if (!res.ok || !data || !data.ok) {
    throw new Error((data && data.message) || 'The AI could not analyse this photo. Fill in the fields by hand.');
  }
  return data.result;
}

// Turns the AI result into the two text fields. Null values are returned as null so
// the caller can leave manual input untouched instead of overwriting it with a guess.
export function toFieldValues(result) {
  return {
    name: result.name || null,
    items: result.contents && result.contents.length ? result.contents.join(', ') : null,
    recommended: result.recommended_items || [],
    capacity: result.available_capacity || null,
  };
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Couldn't read the photo."));
    reader.readAsDataURL(blob);
  });
}
