import { Knex } from 'knex';
import { v4 as uuidv4 } from 'uuid';
import { JWTPayload } from '../auth/jwt.utils';
import { ConflictError, NotFoundError, ValidationError } from '../utils/errors';

/**
 * Review of parents flagged at sync (family.parent_review_flags), by doctors and nurses of
 * the clinic where the flag was raised. Nothing is merged without this decision.
 *
 *   POSSIBLE_DUPLICATE  merge     — same person: children move to the existing record, which
 *                                   gains the fields it was missing; the new record is deleted
 *                       different — different people: the flag is closed
 *   NIN_LINK            confirm   — the automatic link by national ID was right
 *                       undo      — wrong link: the parent is recreated as typed (without that
 *                                   number, or with a corrected one) and the child moved to it
 */
export type ReviewAction = 'merge' | 'different' | 'confirm' | 'undo';

const PARENT_FIELDS = [
  'id', 'nin', 'first_names', 'last_name', 'post_names', 'birth_date', 'gender', 'civil_status', 'phone',
  'email', 'profession', 'address_avenue', 'address_number', 'address_quarter_village', 'address_commune_sector',
  'address_territory', 'address_city', 'address_province', 'territory_id', 'province_id', 'created_at',
];
// Copied onto the kept record only where it has no value (never overwritten).
const MERGEABLE = PARENT_FIELDS.filter((f) => !['id', 'nin', 'first_names', 'last_name', 'created_at'].includes(f));

export class ParentReviewService {
  constructor(private readonly db: Knex) {}

  private async parentWithChildren(q: Knex | Knex.Transaction, id: string | null) {
    if (!id) return null;
    const parent = await q('family.parents').where({ id }).first(PARENT_FIELDS);
    if (!parent) return null;
    const children = await q('family.children')
      .where('father_id', id).orWhere('mother_id', id)
      .orderBy('birth_datetime', 'desc')
      .select('first_names', 'last_name', 'system_id', 'birth_datetime');
    return { ...parent, children };
  }

  /** Open questions for the clinic, oldest first. */
  async list(clinicId: string) {
    const flags = await this.db('family.parent_review_flags as f')
      .join('family.births as b', 'b.id', 'f.birth_id')
      .join('family.children as c', 'c.id', 'b.child_id')
      .where({ 'f.clinic_id': clinicId, 'f.status': 'OPEN' })
      .orderBy('f.raised_at', 'asc')
      .select('f.*', 'c.first_names as child_first_names', 'c.last_name as child_last_name', 'c.system_id as child_system_id');
    const out = [];
    for (const f of flags) {
      out.push({
        id: f.id, kind: f.kind, role: f.role, raised_at: f.raised_at,
        child: { first_names: f.child_first_names, last_name: f.child_last_name, system_id: f.child_system_id },
        parent: await this.parentWithChildren(this.db, f.parent_id),
        candidate: await this.parentWithChildren(this.db, f.candidate_id),
        entered: f.entered,
      });
    }
    return out;
  }

  async resolve(flagId: string, action: ReviewAction, user: JWTPayload, correctedNin?: string | null) {
    return this.db.transaction(async (trx) => {
      const flag = await trx('family.parent_review_flags').where({ id: flagId }).forUpdate().first();
      if (!flag || flag.clinic_id !== user.healthCenterId) throw new NotFoundError('Signalement');
      if (flag.status !== 'OPEN') throw new ConflictError('Ce signalement a déjà été traité');

      let status: string;
      let details: Record<string, unknown> = {};
      if (flag.kind === 'POSSIBLE_DUPLICATE' && action === 'merge') {
        details = await this.merge(trx, flag);
        status = 'MERGED';
      } else if (flag.kind === 'POSSIBLE_DUPLICATE' && action === 'different') {
        status = 'NOT_DUPLICATE';
      } else if (flag.kind === 'NIN_LINK' && action === 'confirm') {
        status = 'LINK_CONFIRMED';
      } else if (flag.kind === 'NIN_LINK' && action === 'undo') {
        details = await this.undoLink(trx, flag, user, correctedNin);
        status = 'LINK_UNDONE';
      } else {
        throw new ValidationError(`Action « ${action} » impossible pour ce signalement`);
      }

      const now = new Date().toISOString();
      await trx('family.parent_review_flags').where({ id: flagId })
        .update({ status, resolved_by: user.userId, resolved_at: now });
      await trx('audit.events').insert({
        service: 'births', actor_type: 'STAFF', actor_id: user.userId, actor_username: user.username,
        action: `PARENT_REVIEW_${status}`, entity_type: 'parent', entity_id: flag.parent_id,
        clinic_id: flag.clinic_id, result: 'SUCCESS',
        new_values: JSON.stringify({ flag_id: flagId, kind: flag.kind, candidate_id: flag.candidate_id, ...details }),
      });
      return { id: flagId, status, ...details };
    });
  }

  /** Same person: keep the existing record (candidate), move children to it, delete the new one. */
  private async merge(trx: Knex.Transaction, flag: any) {
    const keep = await trx('family.parents').where({ id: flag.candidate_id }).forUpdate().first();
    const remove = await trx('family.parents').where({ id: flag.parent_id }).forUpdate().first();
    if (!keep || !remove) {
      throw new ConflictError("L'une des deux fiches n'existe plus : choisissez « personnes différentes » pour clore");
    }
    if (keep.nin && remove.nin && keep.nin !== remove.nin) {
      throw new ConflictError("Les deux fiches ont des numéros d'identité différents : ce ne peut pas être la même personne");
    }
    const column = flag.role === 'father' ? 'father_id' : 'mother_id';
    const moved = await trx('family.children').where(column, remove.id).update({ [column]: keep.id, updated_at: new Date().toISOString() });
    // A record may be the father in one registration and the mother in none — move both roles.
    await trx('family.children').where(column === 'father_id' ? 'mother_id' : 'father_id', remove.id)
      .update({ [column === 'father_id' ? 'mother_id' : 'father_id']: keep.id });

    // Other open questions about the deleted record now concern the kept one.
    await trx('family.parent_review_flags').where({ status: 'OPEN', parent_id: remove.id }).whereNot('id', flag.id)
      .update({ parent_id: keep.id });
    await trx('family.parent_review_flags').where({ status: 'OPEN', candidate_id: remove.id }).whereNot('id', flag.id)
      .update({ candidate_id: keep.id });
    await trx('family.parent_review_flags').where({ status: 'OPEN' }).whereRaw('parent_id = candidate_id')
      .update({ status: 'OBSOLETE' });

    await trx('family.parents').where({ id: remove.id }).delete();
    const fill: Record<string, unknown> = {};
    for (const f of MERGEABLE) if (keep[f] == null && remove[f] != null) fill[f] = remove[f];
    if (!keep.nin && remove.nin) fill.nin = remove.nin;  // safe now that the other record is gone
    if (Object.keys(fill).length) await trx('family.parents').where({ id: keep.id }).update({ ...fill, updated_at: new Date().toISOString() });
    return { kept_id: keep.id, removed_id: remove.id, children_moved: moved, fields_filled: Object.keys(fill) };
  }

  /** Wrong link by national ID: recreate the parent as typed and attach this birth's child to it. */
  private async undoLink(trx: Knex.Transaction, flag: any, user: JWTPayload, correctedNin?: string | null) {
    const nin = correctedNin?.trim() || null;
    if (nin && !/^\d{9}$/.test(nin)) throw new ValidationError("Le numéro d'identité doit comporter 9 chiffres");
    if (nin && await trx('family.parents').where({ nin }).first('id')) {
      throw new ConflictError("Ce numéro d'identité appartient déjà à une autre fiche");
    }
    const entered = flag.entered ?? {};
    const now = new Date().toISOString();
    const id = uuidv4();
    await trx('family.parents').insert({
      ...Object.fromEntries(Object.entries(entered).filter(([k]) => PARENT_FIELDS.includes(k))),
      id, nin, created_by: user.userId, updated_by: user.userId, sync_status: 'SYNCED', created_at: now, updated_at: now,
    });
    const birth = await trx('family.births').where({ id: flag.birth_id }).first('child_id');
    const column = flag.role === 'father' ? 'father_id' : 'mother_id';
    await trx('family.children').where({ id: birth.child_id, [column]: flag.parent_id }).update({ [column]: id, updated_at: now });
    return { new_parent_id: id, previous_parent_id: flag.parent_id };
  }
}
