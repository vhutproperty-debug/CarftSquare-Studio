import OpsShell from '@/components/ops/OpsShell';
import ImportContacts from '@/components/ops/whatsapp/ImportContacts';

export const dynamic = 'force-dynamic';

export default function OpsWhatsAppImportPage() {
  return (
    <OpsShell
      title="Import contacts"
      subtitle="Ops > WhatsApp. Map a CSV or Excel file so inbox rows show a name and project."
      pipelineStage="demand"
    >
      <ImportContacts />
    </OpsShell>
  );
}
