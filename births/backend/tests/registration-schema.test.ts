import { randomUUID } from 'crypto';
import { registrationSchema } from '../src/services/sync.service';

const registration = (clinical: object, vaccines: object) => ({
  client_id: randomUUID(),
  recorded_at: '2026-12-06T10:00:00+01:00',
  father_unknown: true,
  mother: { client_id: randomUUID(), data: { first_names: 'Neema', last_name: 'Test', gender: 'F' } },
  child: { first_names: 'Baraka', last_name: 'Test', birth_datetime: '2026-12-06T08:00', gender: 'M' },
  clinical,
  vaccines,
});

describe('registration: Oui/Non answers', () => {
  it("accepts the forms' 'yes' / 'no' and reads them as booleans", () => {
    const r = registrationSchema.parse(registration(
      { physical_exam_done: 'yes', exam_date: '2026-12-06T09:00', physical_exam_notes: 'RAS' },
      { hepatitis_b_administered: 'yes', bcg_administered: 'no', vitamin_k_administered: '', ophthalmic_administered: true }));
    expect(r.clinical?.physical_exam_done).toBe(true);
    expect(r.vaccines?.hepatitis_b_administered).toBe(true);
    expect(r.vaccines?.bcg_administered).toBe(false);
    expect(r.vaccines?.vitamin_k_administered).toBeUndefined();
    expect(r.vaccines?.ophthalmic_administered).toBe(true);
  });

  it('still refuses anything else', () => {
    expect(registrationSchema.safeParse(registration({ physical_exam_done: 'peut-être' }, {})).success).toBe(false);
  });
});
