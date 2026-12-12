import { useNavigate } from 'react-router-dom';
import { useBirthDraftStore } from '../../../stores/birth-draft.store';
import { Button } from '../../../components/ui/Button';
import { Download, Home, Plus, CloudOff, Hourglass, CheckCircle2, FileClock } from 'lucide-react';
import { Card, IconTile, Notice } from '../../../components/ui/Card';
import { StatusChip } from '../../../components/ui/Display';
import { CertificatePreview } from './CertificatePreview';
import { api } from '../../../services/api';
import { useOfflineStore } from '../../../offline/sync';

/**
 * Étape 8 : Acte de naissance généré — Écran de confirmation finale.
 *
 * ⚠️ Le document PDF généré est un PRÉ-ENREGISTREMENT.
 * Il ne constitue PAS un acte de naissance juridiquement valable.
 */
export function CertificateStep() {
  const navigate = useNavigate();
  const store = useBirthDraftStore();
  const result = useOfflineStore((s) => (store.birthId ? s.results[store.birthId] : undefined));
  const outcome = store.submitOutcome ?? 'created';
  const flagged = (result?.warnings ?? []).length > 0;

  const handleDownloadPDF = async () => {
    if (!store.birthId) return;
    try {
      const response = await api.get(`/births/${store.birthId}/certificate/pdf`, {
        responseType: 'blob',
      });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `acte_naissance_${store.birthId}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Erreur téléchargement PDF:', err);
    }
  };

  const handleNewBirth = () => {
    store.reset();
    navigate('/births/new');
  };

  const handleGoHome = () => {
    store.reset();
    navigate('/');
  };

  return (
    <div className={outcome === 'created' ? 'grid grid-cols-1 lg:grid-cols-2 gap-5 items-start' : 'max-w-lg mx-auto'}>
      <div className="space-y-4">
        <Card className="p-5 sm:p-7 text-center space-y-4 relative overflow-hidden">
          <div aria-hidden="true" className="absolute -top-16 left-1/2 -translate-x-1/2 w-64 h-64 rounded-full bg-accent-50" />

          {outcome === 'queued' && (
            <>
              <div className="relative flex justify-center pt-2">
                <IconTile icon={<CloudOff />} tone="warn" size="lg" />
              </div>
              <div className="relative" data-testid="outcome-queued">
                <h2 className="text-headline-lg-mobile sm:text-headline-lg font-bold text-heading">Enregistré sur cet appareil</h2>
                <p className="text-body-md text-muted mt-2">
                  Pas de connexion au serveur. L'enregistrement est conservé, chiffré, et sera envoyé
                  automatiquement dès le retour de la connexion. L'identifiant et l'acte seront alors disponibles
                  dans « Synchronisation ».
                </p>
              </div>
            </>
          )}

          {outcome === 'draft' && (
            <>
              <div className="relative flex justify-center pt-2">
                <IconTile icon={<Hourglass />} tone="warn" size="lg" />
              </div>
              <div className="relative" data-testid="outcome-draft">
                <h2 className="text-headline-lg-mobile sm:text-headline-lg font-bold text-heading">En attente de confirmation</h2>
                <p className="text-body-md text-muted mt-2">
                  L'enregistrement est transmis. Un médecin ou un infirmier doit le confirmer pour
                  délivrer l'identifiant et l'acte.
                </p>
              </div>
            </>
          )}

          {outcome === 'created' && (
            <>
              <div className="relative flex justify-center pt-2">
                <IconTile icon={<CheckCircle2 />} tone="ok" size="lg" />
              </div>
              <div className="relative" data-testid="outcome-created">
                <h2 className="text-headline-lg-mobile sm:text-headline-lg font-bold text-heading">Enregistrement validé</h2>
                <p className="text-body-md text-muted mt-2">
                  Le dossier de naissance a été enregistré avec succès.
                </p>
              </div>

              {/* Identifiant provisoire */}
              <div className="relative bg-subtle rounded-tile p-4 sm:p-5 space-y-2">
                <p className="text-body-sm font-semibold text-muted">
                  Identifiant système (provisoire)
                </p>
                <p className="text-headline-md sm:text-[26px] sm:leading-8 font-bold font-id text-heading break-all">
                  {store.childData?.system_id ?? 'En cours de génération...'}
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  <StatusChip tone="warn" icon={<FileClock />}>Pré-enregistrement</StatusChip>
                </div>
                <p className="text-body-sm text-warn-fg font-medium">
                  ⚠️ ID provisoire — À valider par l'autorité compétente
                </p>
              </div>

              <Button fullWidth size="lg" onClick={handleDownloadPDF} className="relative gap-2">
                <Download className="w-5 h-5" />
                Télécharger l'acte (PDF)
              </Button>
            </>
          )}
        </Card>

        {flagged && (
          <Notice tone="warn" className="text-left">
            Un parent a été relié à une fiche existante (même numéro d'identité) ou signalé comme doublon
            possible. Un médecin ou un infirmier du centre le vérifiera dans « Doublons possibles ».
          </Notice>
        )}

        {/* Avertissement légal */}
        <div className="provisoire-banner text-left">
          Ce document est un PRÉ-ENREGISTREMENT et ne constitue pas un acte de naissance
          juridiquement valable au sens de la Loi n°87-010 du 1er août 1987 portant
          Code de la famille (RDC). La validation officielle par un officier d'état civil est requise.
        </div>

        {/* Actions */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Button fullWidth variant="secondary" onClick={handleNewBirth} className="gap-2">
            <Plus className="w-5 h-5" />
            Nouvel enregistrement
          </Button>

          <Button fullWidth variant="secondary" onClick={handleGoHome} className="gap-2">
            <Home className="w-5 h-5" />
            Retour au tableau de bord
          </Button>
        </div>
      </div>

      {outcome === 'created' && (
        <CertificatePreview
          child={store.childData}
          father={store.fatherData}
          mother={store.motherData}
          fatherUnknown={store.fatherUnknown}
          motherUnknown={store.motherUnknown}
        />
      )}
    </div>
  );
}
