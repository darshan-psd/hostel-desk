import { useState } from 'react';
import { Download, Power, Printer, QrCode, RefreshCw } from 'lucide-react';
import QrCodeImage from '@/components/qr/QrCodeImage.jsx';
import QrPrintSheet from '@/components/qr/QrPrintSheet.jsx';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card, CardBody, CardHeader } from '@/components/ui/Card.jsx';
import ConfirmDialog from '@/components/ui/ConfirmDialog.jsx';
import { useToast } from '@/hooks/useToast.js';
import { getErrorMessage } from '@/utils/errors.js';
import { formatDateTime, formatRelative } from '@/utils/format.js';
import { downloadQrPoster } from '@/utils/qr.js';

/**
 * A registration QR code (a hostel's or a room's) with download, print,
 * regenerate and on/off controls.
 *
 * @param {{
 *   title: string, subtitle?: import('react').ReactNode, qr: object | null, poster: object | null,
 *   name: string, printedAt: string, size?: number,
 *   onRegenerate: () => Promise<object>, onSetStatus: (status: string) => Promise<object>, onChanged: (updated: object) => void,
 * }} props
 */
export default function QrCard({ title, subtitle, qr, poster, name, printedAt, size = 168, onRegenerate, onSetStatus, onChanged }) {
  const toast = useToast();
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [printing, setPrinting] = useState(false);

  const run = async () => {
    setBusy(true);
    try {
      const updated = confirm === 'regenerate' ? await onRegenerate() : await onSetStatus(qr.status === 'active' ? 'inactive' : 'active');
      toast.success(confirm === 'regenerate' ? 'New QR code generated. Print and replace the old one.' : updated.qr.status === 'active' ? 'QR code activated.' : 'QR code deactivated.');
      setConfirm(null);
      onChanged(updated);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader
        title={title}
        description={subtitle}
        icon={QrCode}
        action={qr && <Badge tone={qr.status === 'active' ? 'green' : 'gray'} dot>{qr.status === 'active' ? 'Active' : 'Inactive'}</Badge>}
      />
      <CardBody>
        {!qr ? (
          <div className="text-center">
            <p className="text-sm text-slate-500">There is no QR code for {name} yet.</p>
            <Button className="mt-3" leftIcon={QrCode} onClick={() => setConfirm('regenerate')}>
              Generate QR code
            </Button>
          </div>
        ) : (
          <div className="flex flex-col items-center">
            <div className={qr.status === 'active' ? '' : 'opacity-40 grayscale'}>
              <QrCodeImage value={qr.registrationUrl} size={size} alt={`Registration QR code for ${name}`} />
            </div>
            <p className="mt-2 text-xs text-slate-500">
              Version {qr.version} · {qr.scanCount} scan(s){qr.lastScannedAt ? ` · last ${formatRelative(qr.lastScannedAt)}` : ''}
            </p>
            <p className="text-xs text-slate-400">Generated {formatDateTime(qr.generatedAt)}</p>
            <div className="mt-4 grid w-full grid-cols-2 gap-2">
              <Button size="sm" variant="secondary" leftIcon={Download} onClick={() => downloadQrPoster(poster)}>
                Download
              </Button>
              <Button size="sm" variant="secondary" leftIcon={Printer} onClick={() => setPrinting(true)}>
                Print
              </Button>
              <Button size="sm" variant="secondary" leftIcon={RefreshCw} onClick={() => setConfirm('regenerate')}>
                Regenerate
              </Button>
              <Button size="sm" variant="secondary" leftIcon={Power} onClick={() => setConfirm('status')}>
                {qr.status === 'active' ? 'Deactivate' : 'Activate'}
              </Button>
            </div>
          </div>
        )}
      </CardBody>
      <ConfirmDialog
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        loading={busy}
        tone={confirm === 'status' && qr?.status === 'active' ? 'danger' : 'primary'}
        title={confirm === 'regenerate' ? (qr ? 'Regenerate this QR code?' : 'Generate a QR code?') : qr?.status === 'active' ? 'Deactivate this QR code?' : 'Activate this QR code?'}
        message={
          confirm === 'regenerate'
            ? qr
              ? `The printed code ${printedAt} will stop working immediately. You will need to print and put up the new one.`
              : `Students will be able to register for ${name} by scanning it.`
            : qr?.status === 'active'
              ? 'Scanning it will show "not valid" until you activate it again.'
              : 'Students will be able to register by scanning it again.'
        }
        confirmLabel={confirm === 'regenerate' ? (qr ? 'Regenerate' : 'Generate') : qr?.status === 'active' ? 'Deactivate' : 'Activate'}
        onConfirm={run}
      />
      {printing && poster && <QrPrintSheet posters={[poster]} onDone={() => setPrinting(false)} />}
    </Card>
  );
}
