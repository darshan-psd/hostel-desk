import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Hash, Search } from 'lucide-react';
import { studentApi } from '@/api/student.api.js';
import ComplaintCardList from '@/components/complaints/ComplaintCardList.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card, CardBody, CardHeader } from '@/components/ui/Card.jsx';
import FormField from '@/components/ui/FormField.jsx';
import Input from '@/components/ui/Input.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { getErrorMessage, getFieldErrors } from '@/utils/errors.js';

export default function TrackComplaintPage() {
  useDocumentTitle('Track complaint');
  const navigate = useNavigate();
  const [ticket, setTicket] = useState('');
  const [error, setError] = useState('');
  const [searching, setSearching] = useState(false);
  const active = useAsync((signal) => studentApi.listComplaints({ group: 'open', pageSize: 5, sort: 'updated' }, { signal }), []);

  const handleSubmit = async (event) => {
    event.preventDefault();
    const value = ticket.trim().toUpperCase();
    if (!/^HMD-\d{4}-\d{5,}$/.test(value)) {
      setError('Enter a ticket ID like HMD-2026-00125');
      return;
    }
    setSearching(true);
    try {
      const { id } = await studentApi.track(value);
      navigate(`/student/complaints/${id}`);
    } catch (err) {
      setError(getFieldErrors(err).ticket ?? getErrorMessage(err));
      setSearching(false);
    }
  };

  return (
    <>
      <PageHeader title="Track a complaint" description="Enter the ticket ID you received when you raised the complaint." />
      <div className="grid items-start gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-2">
          <CardBody>
            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <FormField label="Ticket ID" htmlFor="ticket" error={error}>
                <Input
                  id="ticket"
                  leftIcon={Hash}
                  placeholder="HMD-2026-00125"
                  autoCapitalize="characters"
                  spellCheck={false}
                  className="font-mono uppercase"
                  value={ticket}
                  onChange={(event) => {
                    setTicket(event.target.value);
                    setError('');
                  }}
                  error={error}
                  aria-describedby="ticket-message"
                />
              </FormField>
              <Button type="submit" leftIcon={Search} loading={searching} fullWidth>
                Track complaint
              </Button>
            </form>
          </CardBody>
        </Card>
        <Card className="overflow-hidden lg:col-span-3">
          <CardHeader title="Your open complaints" description="Recently updated first." />
          <ComplaintCardList
            items={active.data?.items}
            loading={active.loading}
            linkTo={(item) => `/student/complaints/${item.id}`}
            dateField="statusChangedAt"
            dateLabel="Updated"
            empty={{ title: 'No open complaints', description: 'Everything you reported has been closed.' }}
          />
        </Card>
      </div>
    </>
  );
}
