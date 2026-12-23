import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

/** The link as a code to scan; the link itself is on the image for tests to read. */
export function QrImage({ url }: { readonly url: string }) {
  const [image, setImage] = useState('');
  useEffect(() => void QRCode.toDataURL(url, { margin: 1, width: 320 }).then(setImage), [url]);
  return image ? <img className="qr block max-w-full rounded-md" src={image} alt={url} data-url={url} /> : null;
}
