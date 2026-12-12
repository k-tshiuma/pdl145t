import { PDFDocument, PDFPage, rgb, StandardFonts, PDFFont, RGB } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import QRCode from 'qrcode';
import { config } from '../config';
import { getDatabase } from '../database/connection';
import { logger } from '../utils/logger';
import { IBirthRepository } from '../repositories/interfaces/IBirthRepository';
import { IChildRepository } from '../repositories/interfaces/IChildRepository';
import { IParentRepository } from '../repositories/interfaces/IParentRepository';
import { ICertificateRepository } from '../repositories/interfaces/ICertificateRepository';
import { NotFoundError } from '../utils/errors';

/** The ministry logo shown in the certificate header (births/backend/assets), read once. */
const MINISTRY_LOGO = path.resolve(__dirname, '../../assets/ministry-logo.png');
let ministryLogo: Buffer | null | undefined;
function readMinistryLogo(): Buffer | null {
  if (ministryLogo === undefined) {
    try {
      ministryLogo = fs.readFileSync(MINISTRY_LOGO);
    } catch (err) {
      logger.warn('Ministry logo missing: certificates are drawn without it', { error: (err as Error).message });
      ministryLogo = null;
    }
  }
  return ministryLogo;
}

/** Plus Jakarta Sans (SIL OFL, births/backend/assets/fonts), read once; Helvetica if missing. */
const FONT_DIR = path.resolve(__dirname, '../../assets/fonts');
let jakarta: { regular: Buffer; bold: Buffer } | null | undefined;
function readJakarta(): { regular: Buffer; bold: Buffer } | null {
  if (jakarta === undefined) {
    try {
      jakarta = {
        regular: fs.readFileSync(path.join(FONT_DIR, 'PlusJakartaSans-Regular.ttf')),
        bold: fs.readFileSync(path.join(FONT_DIR, 'PlusJakartaSans-Bold.ttf')),
      };
    } catch (err) {
      logger.warn('Certificate font missing: certificates use Helvetica', { error: (err as Error).message });
      jakarta = null;
    }
  }
  return jakarta;
}

/** Certificate colours: accent only for the frame, rules and section titles (DESIGN.md). */
const hex = (h: string): RGB => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
const PALETTE = {
  ink: hex('#1A1A1A'),
  muted: hex('#5C5C5C'),
  accent: hex('#C8460A'),      // frame, rules
  accentText: hex('#A3380A'),  // section titles
  accentSoft: hex('#F6C9AE'),  // light rule under section titles
  warnBg: hex('#FEF3C7'), warnFg: hex('#92400E'), warnLine: hex('#D97706'),
  okBg: hex('#DCFCE7'), okFg: hex('#166534'), okLine: hex('#16A34A'),
  white: rgb(1, 1, 1),
};
type Palette = typeof PALETTE;

/**
 * Service de génération des actes de naissance au format PDF.
 *
 * ⚠️ AVERTISSEMENT LÉGAL :
 * Le document PDF généré par ce service est un DOCUMENT DE PRÉ-ENREGISTREMENT.
 * Il ne constitue PAS un acte de naissance juridiquement valable au sens
 * de la Loi n°87-010 du 1er août 1987 portant Code de la famille (RDC).
 *
 * La valeur juridique, le format officiel et la procédure de certification
 * doivent être définis par les autorités de l'état civil compétentes.
 *
 * Éléments nécessitant validation officielle avant production :
 * - Format et numérotation de l'acte
 * - Inclusion du QR code (légalité à vérifier)
 * - Signature numérique (reconnaissance légale en RDC à vérifier)
 * - En-tête officiel et armoiries de la RDC
 */
export class PDFService {
  constructor(
    private readonly birthRepo: IBirthRepository,
    private readonly childRepo: IChildRepository,
    private readonly parentRepo: IParentRepository,
    private readonly certRepo: ICertificateRepository,
  ) {}

  /**
   * Génère le PDF de l'acte de naissance et le sauvegarde sur le disque.
   * Met à jour le certificat avec le chemin du PDF et son hash.
   *
   * @returns Le buffer du PDF généré.
   */
  async generateCertificatePDF(certificateId: string): Promise<Buffer> {
    const cert = await this.certRepo.findById(certificateId);
    if (!cert) throw new NotFoundError('Certificat');

    const birth = await this.birthRepo.findById(cert.birth_id);
    if (!birth) throw new NotFoundError('Dossier de naissance');

    const child = await this.childRepo.findById(birth.child_id);
    if (!child) throw new NotFoundError('Enfant');

    const father = child.father_id ? await this.parentRepo.findById(child.father_id) : null;
    const mother = child.mother_id ? await this.parentRepo.findById(child.mother_id) : null;

    // Créer le document PDF (A4)
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([595, 842]); // A4 en points
    const { width, height } = page.getSize();

    // Polices
    const fonts = readJakarta();
    let fontBold: PDFFont;
    let fontRegular: PDFFont;
    if (fonts) {
      pdfDoc.registerFontkit(fontkit);
      fontBold = await pdfDoc.embedFont(fonts.bold, { subset: true });
      fontRegular = await pdfDoc.embedFont(fonts.regular, { subset: true });
    } else {
      fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
      fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
    }
    const c = PALETTE;
    const margin = 44;
    const right = width - margin;
    const centered = (text: string, font: PDFFont, size: number) => (width - font.widthOfTextAtSize(text, size)) / 2;

    // ── Cadre ───────────────────────────────────────────────────────────
    page.drawRectangle({ x: 20, y: 20, width: width - 40, height: height - 40, borderColor: c.accent, borderWidth: 1.2 });

    // ── En-tête ─────────────────────────────────────────────────────────
    page.drawText('RÉPUBLIQUE DÉMOCRATIQUE DU CONGO', {
      x: margin, y: height - 56, size: 13, font: fontBold, color: c.ink,
    });

    // Ministry logo (the logo spells out the ministry's name).
    const logoBox = { x: margin, y: height - 124, width: 0, height: 56 };
    const logoPng = readMinistryLogo();
    if (logoPng) {
      const logo = await pdfDoc.embedPng(logoPng);
      const logoSize = logo.scaleToFit(190, logoBox.height);
      logoBox.width = logoSize.width;
      page.drawImage(logo, { x: logoBox.x, y: logoBox.y, ...logoSize });
    } else {
      page.drawText('MINISTÈRE DE LA SANTÉ PUBLIQUE', {
        x: margin, y: height - 84, size: 11, font: fontRegular, color: c.muted,
      });
    }

    if (logoBox.width) {
      page.drawLine({
        start: { x: logoBox.x + logoBox.width + 12, y: logoBox.y + 6 },
        end: { x: logoBox.x + logoBox.width + 12, y: logoBox.y + logoBox.height - 6 },
        thickness: 1, color: c.accentSoft,
      });
    }
    page.drawText('PROGRAMME PDL-145T', {
      x: logoBox.width ? logoBox.x + logoBox.width + 24 : margin,
      y: logoBox.width ? logoBox.y + logoBox.height / 2 - 4 : height - 104,
      size: 10,
      font: fontBold,
      color: c.muted,
    });

    // ── QR code de vérification (en haut à droite) ──────────────────────
    // The QR code opens the public verification page for this certificate.
    const qrData = `${config.pdf.verifyBaseUrl}/${cert.id}`;
    const qrPng = await QRCode.toBuffer(qrData, { type: 'png', errorCorrectionLevel: 'M', margin: 1, width: 300 });
    const qrImage = await pdfDoc.embedPng(qrPng);
    const qrSize = 92;
    page.drawRectangle({ x: right - qrSize - 6, y: height - 136, width: qrSize + 6, height: qrSize + 6, borderColor: c.accentSoft, borderWidth: 1 });
    page.drawImage(qrImage, { x: right - qrSize - 3, y: height - 133, width: qrSize, height: qrSize });

    // Filet d'en-tête
    page.drawLine({ start: { x: margin, y: height - 148 }, end: { x: right, y: height - 148 }, thickness: 2, color: c.accent });

    // ── Titre du document ─────────────────────────────────────────────────
    const titleY = height - 186;
    page.drawText('ACTE DE NAISSANCE', {
      x: centered('ACTE DE NAISSANCE', fontBold, 22), y: titleY, size: 22, font: fontBold, color: c.ink,
    });

    // Dates of events at the clinic are shown in the clinic's time zone.
    const clinic = await this.clinicInfo(birth.health_center_id);
    // Once validated by the civil registrar (decision 0001), the act carries its number and the validation.
    const validated = cert.legal_status === 'LEGALLY_VALIDATED';
    const registrar = validated && cert.validated_by ? await this.staffName(cert.validated_by) : null;
    const stateFg = validated ? c.okFg : c.warnFg;

    const subtitle = validated ? "- ACTE VALIDÉ PAR L'OFFICIER D'ÉTAT CIVIL -" : '- DOCUMENT DE PRÉ-ENREGISTREMENT -';
    page.drawText(subtitle, {
      x: centered(subtitle, fontBold, 10), y: titleY - 22, size: 10, font: fontBold, color: stateFg,
    });

    // (!) Mention légale prominente
    const bannerY = titleY - 66;
    page.drawRectangle({ x: margin, y: bannerY, width: right - margin, height: 30, color: validated ? c.okBg : c.warnBg });
    page.drawRectangle({ x: margin, y: bannerY, width: 4, height: 30, color: validated ? c.okLine : c.warnLine });
    page.drawText(
      validated
        ? `Validé le ${new Date(cert.validated_at!).toLocaleDateString('fr-FR', { timeZone: clinic.timezone })}`
          + ` par ${registrar ?? "l'officier d'état civil"}, officier d'état civil${clinic.location ? ` (${clinic.location})` : ''}.`
        : '(!) Ce document est un pré-enregistrement. Validation officielle par l\'officier d\'état civil requise.',
      { x: margin + 14, y: bannerY + 11, size: 8.5, font: fontBold, color: stateFg }
    );

    // ── Numéro de dossier ─────────────────────────────────────────────────
    const refY = bannerY - 30;
    page.drawText(validated ? `N° de l'acte : ${cert.certificate_number}` : `N° de dossier : ${cert.certificate_number ?? 'En attente d\'attribution'}`, {
      x: margin, y: refY, size: 10, font: fontBold, color: c.ink,
    });

    const issued = `Date d'émission : ${new Date().toLocaleDateString('fr-FR', { timeZone: clinic.timezone })}`;
    page.drawText(issued, {
      x: right - fontRegular.widthOfTextAtSize(issued, 10), y: refY, size: 10, font: fontRegular, color: c.ink,
    });

    // ── Section : Identité de l'enfant ────────────────────────────────────
    let y = refY - 28;
    y = this.drawSection(page, fontBold, 'IDENTITÉ DE L\'ENFANT', y, margin, right, c);

    const childFullName = [child.first_names, child.last_name, child.post_names].filter(Boolean).join(' ');
    y = this.drawField(page, fontBold, fontRegular, 'Nom complet', childFullName, y, c);
    y = this.drawField(page, fontBold, fontRegular, 'Identifiant système', `${child.system_id ?? 'Non attribué'} (!) Provisoire`, y, c);
    y = this.drawField(page, fontBold, fontRegular, 'Date et heure de naissance', this.formatDateTime(child.birth_datetime), y, c);
    y = this.drawField(page, fontBold, fontRegular, 'Lieu de naissance', child.birth_place ?? 'Non renseigné', y, c);
    y = this.drawField(page, fontBold, fontRegular, 'Sexe', child.gender === 'M' ? 'Masculin' : child.gender === 'F' ? 'Féminin' : 'Non déterminé', y, c);
    y = this.drawField(page, fontBold, fontRegular, 'Type de naissance', this.translateBirthType(child.birth_type), y, c);

    // ── Section : Père ────────────────────────────────────────────────────
    y -= 8;
    y = this.drawSection(page, fontBold, 'PÈRE', y, margin, right, c);

    if (child.father_unknown) {
      y = this.drawField(page, fontBold, fontRegular, 'Statut', `Père inconnu - ${child.father_unknown_reason ?? 'Raison non précisée'} (!) À valider`, y, c);
    } else if (father) {
      const fatherName = [father.first_names, father.last_name, father.post_names].filter(Boolean).join(' ');
      y = this.drawField(page, fontBold, fontRegular, 'Nom complet', fatherName, y, c);
      y = this.drawField(page, fontBold, fontRegular, 'Numéro d\'Identité', father.nin ?? 'Non renseigné', y, c);
      y = this.drawField(page, fontBold, fontRegular, 'Date de naissance', father.birth_date ?? 'Non renseignée', y, c);
    } else {
      y = this.drawField(page, fontBold, fontRegular, 'Statut', 'Informations non disponibles', y, c);
    }

    // ── Section : Mère ────────────────────────────────────────────────────
    y -= 8;
    y = this.drawSection(page, fontBold, 'MÈRE', y, margin, right, c);

    if (child.mother_unknown) {
      y = this.drawField(page, fontBold, fontRegular, 'Statut', `Mère inconnue - ${child.mother_unknown_reason ?? 'Raison non précisée'} (!) À valider`, y, c);
    } else if (mother) {
      const motherName = [mother.first_names, mother.last_name, mother.post_names].filter(Boolean).join(' ');
      y = this.drawField(page, fontBold, fontRegular, 'Nom complet', motherName, y, c);
      y = this.drawField(page, fontBold, fontRegular, 'Numéro d\'Identité', mother.nin ?? 'Non renseigné', y, c);
      y = this.drawField(page, fontBold, fontRegular, 'Date de naissance', mother.birth_date ?? 'Non renseignée', y, c);
    }

    // ── Section : Centre d'enregistrement ────────────────────────────────
    y -= 8;
    y = this.drawSection(page, fontBold, 'ENREGISTREMENT', y, margin, right, c);
    y = this.drawField(page, fontBold, fontRegular, 'Centre de santé', clinic.name, y, c);
    if (clinic.location) y = this.drawField(page, fontBold, fontRegular, 'Localisation', clinic.location, y, c);
    y = this.drawField(page, fontBold, fontRegular, 'Date d\'enregistrement', this.formatDateTime(birth.created_at, clinic.timezone), y, c);

    // ── Pied de page ──────────────────────────────────────────────────────
    page.drawLine({
      start: { x: margin, y: 84 },
      end: { x: right, y: 84 },
      thickness: 1.2,
      color: c.accent,
    });

    page.drawText(
      'PDL-145T - Système d\'enregistrement des naissances - République Démocratique du Congo',
      { x: margin, y: 68, size: 7, font: fontRegular, color: c.muted }
    );

    page.drawText(
      validated
        ? `Acte validé par l'officier d'état civil - N° ${cert.certificate_number}`
        : '(!) Document de pré-enregistrement - Non valable comme acte d\'état civil sans validation officielle',
      { x: margin, y: 54, size: 7, font: fontBold, color: stateFg }
    );

    page.drawText(`Vérifier cet acte : scannez le QR code ou ouvrez ${qrData}`, {
      x: margin, y: 40, size: 7, font: fontRegular, color: c.muted,
    });

    // ── Sauvegarder le PDF ────────────────────────────────────────────────
    const pdfBytes = await pdfDoc.save();
    const buffer = Buffer.from(pdfBytes);

    // Hash pour vérification d'intégrité
    const hash = crypto.createHash('sha256').update(buffer).digest('hex');

    // Sauvegarder sur le disque
    if (!fs.existsSync(config.pdf.storagePath)) {
      fs.mkdirSync(config.pdf.storagePath, { recursive: true });
    }

    const filename = `cert_${certificateId}_${Date.now()}.pdf`;
    const filePath = path.join(config.pdf.storagePath, filename);
    fs.writeFileSync(filePath, buffer);

    // Mettre à jour le certificat avec le chemin et le hash
    const relativePath = path.relative(process.cwd(), filePath);
    await this.certRepo.updatePdfPath(certificateId, relativePath, hash);
    await this.certRepo.updateQrCodeData(certificateId, qrData);

    logger.info(`PDF généré : ${filename} (hash: ${hash.slice(0, 8)}...)`);
    return buffer;
  }

  // ── Helpers de rendu ──────────────────────────────────────────────────────

  /**
   * Clinic name, "territory or city, province" and time zone from the clinics view; the id
   * and the server's zone only if it cannot be read.
   */
  /** "First Last" of a staff member (the validating registrar), or null if it cannot be read. */
  private async staffName(staffId: string): Promise<string | null> {
    try {
      const s = await getDatabase()('personnel.v_staff_directory').where({ id: staffId }).first('first_name', 'last_name');
      return s ? `${s.first_name} ${s.last_name}` : null;
    } catch (err) {
      logger.warn('Registrar name unavailable for the certificate', { error: (err as Error).message });
      return null;
    }
  }

  private async clinicInfo(clinicId: string): Promise<{ name: string; location: string | null; timezone?: string }> {
    try {
      const c = await getDatabase()('clinics.v_clinics').where({ id: clinicId })
        .first('name', 'area_name', 'area_kind', 'province_name', 'timezone');
      if (!c) return { name: clinicId, location: null };
      const area = c.area_kind === 'CITY' ? `Ville de ${c.area_name}` : `Territoire de ${c.area_name}`;
      return { name: c.name, location: c.area_name === c.province_name ? c.province_name : `${area}, ${c.province_name}`,
               timezone: c.timezone };
    } catch {
      return { name: clinicId, location: null };
    }
  }

  /** Section title in the accent colour, with a short bar before it and a light rule below. */
  private drawSection(page: PDFPage, fontBold: PDFFont, title: string, y: number, left: number, right: number, c: Palette): number {
    page.drawRectangle({ x: left, y: y - 15, width: 3, height: 12, color: c.accent });
    page.drawText(title, { x: left + 10, y: y - 13, size: 10, font: fontBold, color: c.accentText });
    page.drawLine({ start: { x: left, y: y - 21 }, end: { x: right, y: y - 21 }, thickness: 0.8, color: c.accentSoft });
    return y - 34;
  }

  private drawField(
    page: PDFPage, fontBold: PDFFont, fontReg: PDFFont,
    label: string, value: string, y: number, c: Palette
  ): number {
    page.drawText(`${label} :`, { x: 54, y, size: 9, font: fontBold, color: c.ink });
    page.drawText(value, { x: 212, y, size: 9, font: fontReg, color: c.ink });
    return y - 17;
  }

  /**
   * With a time zone: a moment (timestamptz) shown in that zone. Without: a clinic-local
   * wall time (timestamp, e.g. the birth time), shown exactly as entered.
   */
  private formatDateTime(dt: string, timeZone?: string): string {
    try {
      return new Date(dt).toLocaleString('fr-FR', timeZone ? { timeZone } : undefined);
    } catch {
      return dt;
    }
  }

  private translateBirthType(type: string): string {
    const map: Record<string, string> = {
      SINGLE: 'Naissance unique',
      TWIN: 'Naissance gémellaire',
      TRIPLET: 'Naissance multiple (triplés)',
      OTHER: 'Autre',
    };
    return map[type] ?? type;
  }
}
