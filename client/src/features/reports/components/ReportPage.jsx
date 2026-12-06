import PageHeader from '@/components/ui/PageHeader.jsx';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import ReportFilterBar from './ReportFilterBar.jsx';
import { fmtPeriod } from '../reportUtils.js';
import { ExportPdfButton } from './ReportUI.jsx';

/** Header + filter toolbar shared by every Reports & Analytics page. */
export default function ReportPage({ title, description, reportType, report, period, hide, actions, children }) {
  useDocumentTitle(title);
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Reports & Analytics" title={title}
        description={period ? `${description ? `${description} · ` : ''}${fmtPeriod(period)}` : description} />
      <ReportFilterBar
        filters={report.filters}
        onApply={report.apply}
        onClear={report.clear}
        onRefresh={report.refresh}
        refreshing={report.loading}
        hide={hide}
        actions={(
          <>
            {actions}
            {reportType && <ExportPdfButton reportType={reportType} filters={report.filters} />}
          </>
        )}
      />
      {children}
    </div>
  );
}
