import { useEffect, useState } from 'react';

interface Gpu {
  requestAdapter: () => Promise<{ requestDevice: () => Promise<{ destroy: () => void }> } | null>;
}

async function askForWebGpu() {
  if (!('gpu' in navigator)) return false;
  const adapter = await (navigator.gpu as Gpu).requestAdapter();
  if (!adapter) return false;
  // Chrome can need seconds until the graphics card is free again after another page. The charts start when it is.
  const device = await adapter.requestDevice();
  device.destroy();
  return true;
}

/** Whether the browser has a graphics card for WebGPU, undefined until it has answered. */
export function useWebGpu() {
  const [available, setAvailable] = useState<boolean>();

  useEffect(() => {
    let mounted = true;
    askForWebGpu().catch(() => false).then(found => { if (mounted) setAvailable(found); });
    return () => { mounted = false; };
  }, []);

  return available;
}
