function readImage(source) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('썸네일 이미지를 열 수 없습니다.'));
    image.src = source;
  });
}

function cover(ctx, image, width, height) {
  const scale = Math.max(width / image.width, height / image.height);
  const w = width / scale;
  const h = height / scale;
  ctx.drawImage(image, (image.width - w) / 2, (image.height - h) / 2, w, h, 0, 0, width, height);
}

export async function drawThumbnail(file, text) {
  const source = URL.createObjectURL(file);
  try {
    const image = await readImage(source);
    const canvas = document.createElement('canvas');
    canvas.width = 960;
    canvas.height = 540;
    const ctx = canvas.getContext('2d');
    cover(ctx, image, canvas.width, canvas.height);
    if (text.trim()) {
      ctx.fillStyle = '#153f3c';
      ctx.fillRect(0, 405, 960, 135);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = 'bold 68px system-ui, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(text.trim(), 480, 472, 880);
    }
    return canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(source);
  }
}
