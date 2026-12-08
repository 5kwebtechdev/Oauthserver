/** Convert binary image data without relying on WebView FileReader callbacks. */
export async function rankCardBase64(artwork: Blob): Promise<string> {
  const bytes = new Uint8Array(await artwork.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(binary);
}

/** Add the API referral code to the existing blank plaque without redrawing art. */
export async function renderRankCardImage(artwork: Blob, referralCode: string, native = false): Promise<Blob> {
  const url = native
    ? `data:${artwork.type};base64,${await rankCardBase64(artwork)}`
    : URL.createObjectURL(artwork);
  const image = new Image();
  const canvas = document.createElement('canvas');
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Your achievement image could not be prepared. Please try again.')), 8000);
      image.onload = () => { clearTimeout(timer); resolve(); };
      image.onerror = () => { clearTimeout(timer); reject(new Error('Your achievement image could not be decoded. Please try again.')); };
      image.src = url;
    });
    const longestSide = Math.max(image.naturalWidth, image.naturalHeight);
    if (!longestSide) throw new Error('Your achievement image could not be decoded. Please try again.');
    const scale = native ? Math.min(1, 1440 / longestSide) : 1;
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Your achievement image could not be prepared. Please try again.');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    // All ten original exports share this plaque position, including the
    // smaller silver/blue exports. Coordinates scale with native resolution.
    const centerX = canvas.width * 0.5;
    const centerY = canvas.height * 0.888;
    const maxWidth = canvas.width * 0.38;
    let size = canvas.width * 0.048;
    const font = () => `700 ${size}px Arial, sans-serif`;
    context.font = font();
    while (context.measureText(referralCode).width > maxWidth && size > 8) {
      size -= 1;
      context.font = font();
    }
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillStyle = '#ffffff';
    context.shadowColor = 'rgba(0, 0, 0, 0.65)';
    context.shadowBlur = canvas.width * 0.002;
    context.shadowOffsetY = canvas.height * 0.001;
    context.fillText(referralCode, centerX, centerY, maxWidth);

    return await new Promise<Blob>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Your achievement image could not be saved. Please try again.')), 8000);
      canvas.toBlob(result => {
        clearTimeout(timer);
        if (result) resolve(result);
        else reject(new Error('Your achievement image could not be saved. Please try again.'));
      }, 'image/png');
    });
  } finally {
    image.onload = null;
    image.onerror = null;
    image.src = '';
    if (!native) URL.revokeObjectURL(url);
    canvas.width = canvas.height = 0;
  }
}
