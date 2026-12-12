import { useState } from 'react';
import { Search, UserPlus, IdCard, UserRound } from 'lucide-react';
import { Input } from '../../../components/ui/Input';
import { Button } from '../../../components/ui/Button';
import { Card, Notice, SectionCard } from '../../../components/ui/Card';
import { Avatar, StepTitle } from '../../../components/ui/Display';
import { useBirthDraftStore } from '../../../stores/birth-draft.store';
import { api } from '../../../services/api';
import { useConnectivityStore } from '../../../stores/connectivity.store';
import type { Parent, PaginatedResponse, ApiResponse } from '../../../types';

interface SearchParentsStepProps {
  onNext: () => void;
}

export function SearchParentsStep({ onNext }: SearchParentsStepProps) {
  const store = useBirthDraftStore();
  const [searchNin, setSearchNin] = useState('');
  const [searchName, setSearchName] = useState('');
  const [results, setResults] = useState<Parent[]>([]);
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const offline = useConnectivityStore((s) => s.status === 'offline');

  const handleSearch = async () => {
    setLoading(true);
    setSearchError(null);
    try {
      const params = new URLSearchParams();
      if (searchNin) params.set('nin', searchNin);
      if (searchName) params.set('last_name', searchName);

      const { data } = await api.get<ApiResponse<PaginatedResponse<Parent>>>(`/parents?${params}`);
      setResults(data.data.data);
      setSearched(true);
    } catch {
      // Searching needs the server; offline, the parents are entered as new and matched at sync.
      setSearchError("Recherche impossible sans connexion. Saisissez les parents : les doublons seront vérifiés à l'envoi.");
    } finally {
      setLoading(false);
    }
  };

  const selectParent = (parent: Parent, role: 'father' | 'mother') => {
    if (role === 'father') {
      store.setFatherId(parent.id);
      store.setFatherData({
        nin: parent.nin ?? undefined,
        first_names: parent.first_names,
        last_name: parent.last_name,
        post_names: parent.post_names ?? undefined,
        birth_date: parent.birth_date ?? undefined,
        gender: parent.gender ?? undefined,
      });
    } else {
      store.setMotherId(parent.id);
      store.setMotherData({
        nin: parent.nin ?? undefined,
        first_names: parent.first_names,
        last_name: parent.last_name,
        post_names: parent.post_names ?? undefined,
        birth_date: parent.birth_date ?? undefined,
        gender: parent.gender ?? undefined,
      });
    }
  };

  return (
    <div className="space-y-5">
      <StepTitle title="Recherche des parents">
        Recherchez si les parents sont déjà enregistrés dans le système.
      </StepTitle>

      {/* Formulaire de recherche */}
      <SectionCard title="Rechercher" icon={<Search />}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Input
            label="Numéro d'Identité"
            isIdField
            icon={<IdCard />}
            placeholder="123456789"
            value={searchNin}
            onChange={(e) => setSearchNin(e.target.value)}
            hint="⚠️ Format (9 chiffres) — À valider par l'autorité compétente"
          />
          <Input
            label="Nom de famille"
            icon={<UserRound />}
            placeholder="Nom du parent"
            value={searchName}
            onChange={(e) => setSearchName(e.target.value)}
          />
        </div>

        <Button onClick={handleSearch} loading={loading} disabled={offline} className="gap-2 w-full sm:w-auto">
          <Search className="w-5 h-5" />
          Rechercher
        </Button>
      </SectionCard>

      {/* Résultats */}
      {(searchError || offline) && (
        <Notice tone="warn" role="status">
          {searchError ?? "Hors ligne : la recherche n'est pas disponible. Saisissez les parents : les doublons seront vérifiés à l'envoi."}
        </Notice>
      )}

      {searched && (
        <div className="space-y-3">
          <h3 className="text-headline-sm font-bold text-heading">
            {results.length} résultat{results.length !== 1 ? 's' : ''} trouvé{results.length !== 1 ? 's' : ''}
          </h3>

          {results.map((parent) => (
            <Card
              key={parent.id}
              className="p-4 flex flex-col sm:flex-row sm:items-center gap-3"
            >
              <div className="flex items-center gap-3 flex-1 min-w-0">
                <Avatar name={`${parent.first_names} ${parent.last_name}`} />
                <div className="min-w-0">
                  <p className="text-body-lg font-bold text-heading">
                    {parent.first_names} {parent.last_name}
                  </p>
                  {parent.nin && (
                    <p className="text-body-sm text-muted font-id">Numéro d'Identité : {parent.nin}</p>
                  )}
                  {parent.birth_date && (
                    <p className="text-body-sm text-muted">
                      Né(e) le {new Date(parent.birth_date).toLocaleDateString('fr-FR')}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  className="flex-1 sm:flex-none"
                  onClick={() => { selectParent(parent, 'father'); onNext(); }}
                >
                  Père
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  className="flex-1 sm:flex-none"
                  onClick={() => { selectParent(parent, 'mother'); onNext(); }}
                >
                  Mère
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Bouton nouveau parent */}
      <Card className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-3">
        <p className="flex-1 text-body-md text-heading">
          Parent non trouvé ? Passez à l'étape suivante pour l'enregistrer.
        </p>
        <Button variant="info" onClick={onNext} className="gap-2">
          <UserPlus className="w-5 h-5" />
          Continuer sans recherche
        </Button>
      </Card>
    </div>
  );
}
