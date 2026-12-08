import { PDFDocument, rgb, StandardFonts, PDFFont } from 'pdf-lib';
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
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);

    // Couleurs du design system
    const navyColor = rgb(0.047, 0.137, 0.251);    // #0C2340
    const azureColor = rgb(0.0, 0.467, 0.784);     // #0077C8
    const textColor = rgb(0.067, 0.110, 0.176);    // #111C2D
    const lightGray = rgb(0.906, 0.922, 1.0);      // #E7EEFF

    // ── En-tête ─────────────────────────────────────────────────────────
    // Bannière navale en-tête
    page.drawRectangle({
      x: 0,
      y: height - 120,
      width,
      height: 120,
      color: navyColor,
    });

    page.drawText('RÉPUBLIQUE DÉMOCRATIQUE DU CONGO', {
      x: 40,
      y: height - 32,
      size: 13,
      font: fontBold,
      color: rgb(1, 1, 1),
    });

    // Ministry logo on a white box (the logo spells out the ministry's name).
    const logoBox = { x: 40, y: height - 112, width: 40, height: 64 };
    const logoPng = readMinistryLogo();
    if (logoPng) {
      const logo = await pdfDoc.embedPng(logoPng);
      const logoSize = logo.scaleToFit(200, logoBox.height - 8);
      logoBox.width = logoSize.width + 12;
      page.drawRectangle({ ...logoBox, color: rgb(1, 1, 1) });
      page.drawImage(logo, { x: logoBox.x + 6, y: logoBox.y + 4, ...logoSize });
    } else {
      logoBox.width = 0;
      page.drawText('MINISTÈRE DE LA SANTÉ PUBLIQUE', {
        x: 40, y: height - 72, size: 11, font: fontRegular, color: rgb(0.8, 0.88, 1),
      });
    }

    page.drawText('PROGRAMME PDL-145T', {
      x: logoBox.width ? logoBox.x + logoBox.width + 14 : 40,
      y: logoBox.width ? logoBox.y + logoBox.height / 2 - 4 : height - 92,
      size: 10,
      font: fontRegular,
      color: rgb(0.8, 0.88, 1),
    });

    // ── QR code de vérification (dans le bandeau, à droite) ───────────────
    // The QR code opens the public verification page for this certificate.
    const qrData = `${config.pdf.verifyBaseUrl}/${cert.id}`;
    const qrPng = await QRCode.toBuffer(qrData, { type: 'png', errorCorrectionLevel: 'M', margin: 1, width: 300 });
    const qrImage = await pdfDoc.embedPng(qrPng);
    const qrSize = 96;
    page.drawRectangle({ x: width - 40 - qrSize - 4, y: height - 116, width: qrSize + 8, height: qrSize + 8, color: rgb(1, 1, 1) });
    page.drawImage(qrImage, { x: width - 40 - qrSize, y: height - 112, width: qrSize, height: qrSize });

    // ── Titre du document ─────────────────────────────────────────────────
    const titleY = height - 160;
    page.drawText('ACTE DE NAISSANCE', {
      x: width / 2 - 110,
      y: titleY,
      size: 20,
      font: fontBold,
      color: navyColor,
    });

    // Dates of events at the clinic are shown in the clinic's time zone.
    const clinic = await this.clinicInfo(birth.health_center_id);
    // Once validated by the civil registrar (decision 0001), the act carries its number and the validation.
    const validated = cert.legal_status === 'LEGALLY_VALIDATED';
    const registrar = validated && cert.validated_by ? await this.staffName(cert.validated_by) : null;
    const jade = rgb(0.0, 0.47, 0.33);

    const subtitle = validated ? "- ACTE VALIDÉ PAR L'OFFICIER D'ÉTAT CIVIL -" : '- DOCUMENT DE PRÉ-ENREGISTREMENT -';
    page.drawText(subtitle, {
      x: (width - fontRegular.widthOfTextAtSize(subtitle, 10)) / 2,
      y: titleY - 25,
      size: 10,
      font: fontRegular,
      color: validated ? jade : rgb(0.7, 0.4, 0),
    });

    // (!) Mention légale prominente
    page.drawRectangle({
      x: 40,
      y: titleY - 65,
      width: width - 80,
      height: 30,
      color: validated ? rgb(0.85, 0.95, 0.9) : rgb(1, 0.855, 0.412), // vert clair / golden yellow clair
    });

    page.drawText(
      validated
        ? `Validé le ${new Date(cert.validated_at!).toLocaleDateString('fr-FR', { timeZone: clinic.timezone })}`
          + ` par ${registrar ?? "l'officier d'état civil"}, officier d'état civil${clinic.location ? ` (${clinic.location})` : ''}.`
        : '(!) Ce document est un pré-enregistrement. Validation officielle par l\'officier d\'état civil requise.',
      {
        x: 50,
        y: titleY - 52,
        size: 8,
        font: fontBold,
        color: validated ? jade : rgb(0.286, 0.235, 0),
      }
    );

    // ── Numéro de dossier ─────────────────────────────────────────────────
    const refY = titleY - 100;
    page.drawText(validated ? `N° de l'acte : ${cert.certificate_number}` : `N° de dossier : ${cert.certificate_number ?? 'En attente d\'attribution'}`, {
      x: 40,
      y: refY,
      size: 10,
      font: fontBold,
      color: navyColor,
    });

    page.drawText(`Date d'émission : ${new Date().toLocaleDateString('fr-FR', { timeZone: clinic.timezone })}`, {
      x: 350,
      y: refY,
      size: 10,
      font: fontRegular,
      color: textColor,
    });

    // ── Section : Identité de l'enfant ────────────────────────────────────
    let y = refY - 40;
    y = this.drawSection(page, fontBold, fontRegular, 'IDENTITÉ DE L\'ENFANT', y, width, navyColor, lightGray);

    const childFullName = [child.first_names, child.last_name, child.post_names].filter(Boolean).join(' ');
    y = this.drawField(page, fontBold, fontRegular, 'Nom complet', childFullName, y, textColor);
    y = this.drawField(page, fontBold, fontRegular, 'Identifiant système', `${child.system_id ?? 'Non attribué'} (!) Provisoire`, y, textColor);
    y = this.drawField(page, fontBold, fontRegular, 'Date et heure de naissance', this.formatDateTime(child.birth_datetime), y, textColor);
    y = this.drawField(page, fontBold, fontRegular, 'Lieu de naissance', child.birth_place ?? 'Non renseigné', y, textColor);
    y = this.drawField(page, fontBold, fontRegular, 'Sexe', child.gender === 'M' ? 'Masculin' : child.gender === 'F' ? 'Féminin' : 'Non déterminé', y, textColor);
    y = this.drawField(page, fontBold, fontRegular, 'Type de naissance', this.translateBirthType(child.birth_type), y, textColor);

    // ── Section : Père ────────────────────────────────────────────────────
    y -= 10;
    y = this.drawSection(page, fontBold, fontRegular, 'PÈRE', y, width, navyColor, lightGray);

    if (child.father_unknown) {
      y = this.drawField(page, fontBold, fontRegular, 'Statut', `Père inconnu - ${child.father_unknown_reason ?? 'Raison non précisée'} (!) À valider`, y, textColor);
    } else if (father) {
      const fatherName = [father.first_names, father.last_name, father.post_names].filter(Boolean).join(' ');
      y = this.drawField(page, fontBold, fontRegular, 'Nom complet', fatherName, y, textColor);
      y = this.drawField(page, fontBold, fontRegular, 'Numéro d\'Identité', father.nin ?? 'Non renseigné', y, textColor);
      y = this.drawField(page, fontBold, fontRegular, 'Date de naissance', father.birth_date ?? 'Non renseignée', y, textColor);
    } else {
      y = this.drawField(page, fontBold, fontRegular, 'Statut', 'Informations non disponibles', y, textColor);
    }

    // ── Section : Mère ────────────────────────────────────────────────────
    y -= 10;
    y = this.drawSection(page, fontBold, fontRegular, 'MÈRE', y, width, navyColor, lightGray);

    if (child.mother_unknown) {
      y = this.drawField(page, fontBold, fontRegular, 'Statut', `Mère inconnue - ${child.mother_unknown_reason ?? 'Raison non précisée'} (!) À valider`, y, textColor);
    } else if (mother) {
      const motherName = [mother.first_names, mother.last_name, mother.post_names].filter(Boolean).join(' ');
      y = this.drawField(page, fontBold, fontRegular, 'Nom complet', motherName, y, textColor);
      y = this.drawField(page, fontBold, fontRegular, 'Numéro d\'Identité', mother.nin ?? 'Non renseigné', y, textColor);
      y = this.drawField(page, fontBold, fontRegular, 'Date de naissance', mother.birth_date ?? 'Non renseignée', y, textColor);
    }

    // ── Section : Centre d'enregistrement ────────────────────────────────
    y -= 10;
    y = this.drawSection(page, fontBold, fontRegular, 'ENREGISTREMENT', y, width, navyColor, lightGray);
    y = this.drawField(page, fontBold, fontRegular, 'Centre de santé', clinic.name, y, textColor);
    if (clinic.location) y = this.drawField(page, fontBold, fontRegular, 'Localisation', clinic.location, y, textColor);
    y = this.drawField(page, fontBold, fontRegular, 'Date d\'enregistrement', this.formatDateTime(birth.created_at, clinic.timezone), y, textColor);

    // ── Pied de page ──────────────────────────────────────────────────────
    page.drawLine({
      start: { x: 40, y: 80 },
      end: { x: width - 40, y: 80 },
      thickness: 1,
      color: navyColor,
    });

    page.drawText(
      'PDL-145T - Système d\'enregistrement des naissances - République Démocratique du Congo',
      { x: 40, y: 65, size: 7, font: fontRegular, color: rgb(0.5, 0.5, 0.5) }
    );

    page.drawText(
      validated
        ? `Acte validé par l'officier d'état civil - N° ${cert.certificate_number}`
        : '(!) Document de pré-enregistrement - Non valable comme acte d\'état civil sans validation officielle',
      { x: 40, y: 50, size: 7, font: fontBold, color: validated ? jade : rgb(0.7, 0.3, 0) }
    );

    page.drawText(`Vérifier cet acte : scannez le QR code ou ouvrez ${qrData}`, {
      x: 40, y: 35, size: 7, font: fontRegular, color: rgb(0.3, 0.3, 0.3),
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

  private drawSection(
    page: any, fontBold: PDFFont, _fontReg: PDFFont,
    title: string, y: number, width: number,
    color: ReturnType<typeof rgb>, bgColor: ReturnType<typeof rgb>
  ): number {
    page.drawRectangle({ x: 40, y: y - 22, width: width - 80, height: 22, color: bgColor });
    page.drawText(title, { x: 48, y: y - 15, size: 10, font: fontBold, color });
    return y - 35;
  }

  private drawField(
    page: any, fontBold: PDFFont, fontReg: PDFFont,
    label: string, value: string, y: number,
    color: ReturnType<typeof rgb>
  ): number {
    page.drawText(`${label} :`, { x: 48, y, size: 9, font: fontBold, color });
    page.drawText(value, { x: 200, y, size: 9, font: fontReg, color });
    return y - 18;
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
