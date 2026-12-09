import { useState } from 'react';
import { Download, Printer, TicketCheck } from 'lucide-react';
import { outpassApi } from '@/api/outpass.api.js';
import Button from '@/components/ui/Button.jsx';
import { useToast } from '@/hooks/useToast.js';
import { getErrorMessage } from '@/utils/errors.js';
import { useOutpassPortal } from '../outpassMeta.js';

const AWAITING = 'Awaiting final approval from the Hostel Warden.';

/** Generate, then download or print, the official document. Generating stays disabled until the Dean has approved. */
export default function DocumentActions({ outpass, onChanged, fullWidth = false }) {
  const { role } = useOutpassPortal();
  const toast = useToast();
  const [busy, setBusy] = useState(null);
  const student = role === 'student';

  const run = async (key, action) => {
    setBusy(key);
    try {
      await action();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };
  const generate = () => run('generate', async () => {
    const { data, message } = await outpassApi.generate(outpass.id);
    toast.success(message);
    onChanged?.(data);
  });
  const print = () => {
    // Opened before the request, while the click still allows a new tab.
    const tab = window.open('', '_blank');
    run('print', async () => {
      try {
        const { blob } = await outpassApi.document(outpass, student);
        const url = URL.createObjectURL(blob);
        if (!tab) {
          toast.info('Allow pop-ups to print, or download the outpass and print it.');
          return;
        }
        // Printing is left to the PDF viewer: a scripted print() can crash it.
        tab.location.href = url;
        toast.info('The outpass is open in a new tab. Use its print button.');
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      } catch (err) {
        tab?.close();
        throw err;
      }
    });
  };

  if (outpass.can.download) {
    return (
      <>
        <Button leftIcon={Download} fullWidth={fullWidth} loading={busy === 'download'} onClick={() => run('download', () => outpassApi.download(outpass, student))}>Download Outpass</Button>
        <Button variant="secondary" leftIcon={Printer} fullWidth={fullWidth} loading={busy === 'print'} onClick={print}>Print Outpass</Button>
      </>
    );
  }
  if (!student || outpass.status === 'DRAFT') return null;
  if (outpass.can.generate) return <Button leftIcon={TicketCheck} fullWidth={fullWidth} loading={busy === 'generate'} onClick={generate}>Generate Outpass</Button>;
  if (!outpass.status.startsWith('PENDING_')) return null;
  return (
    <div className={fullWidth ? 'w-full' : undefined}>
      <Button leftIcon={TicketCheck} fullWidth={fullWidth} disabled aria-describedby="generate-note">Generate Outpass</Button>
      <p id="generate-note" className="mt-1.5 text-xs text-slate-500">{AWAITING}</p>
    </div>
  );
}
