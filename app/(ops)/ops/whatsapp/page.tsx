import OpsShell from '@/components/ops/OpsShell';
import WhatsAppInbox from '@/components/ops/whatsapp/WhatsAppInbox';

export default function OpsWhatsAppPage() {
  return (
    <OpsShell
      title="WhatsApp Inbox"
      subtitle="WhatsApp conversations with the contact name and project. Unit numbers stay inside ops."
      workspace
      pipelineStage="demand"
    >
      <WhatsAppInbox />
    </OpsShell>
  );
}
