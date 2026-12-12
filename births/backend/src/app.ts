import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { config } from './config';
import { logger } from './utils/logger';
import { errorMiddleware, notFoundMiddleware } from './middleware/error.middleware';
import { auditMiddleware } from './middleware/audit.middleware';

// Repositories (PostgreSQL)
import { getDatabase } from './database/connection';
import { PgParentRepository } from './repositories/postgres/PgParentRepository';
import { PgChildRepository } from './repositories/postgres/PgChildRepository';
import { PgBirthRepository } from './repositories/postgres/PgBirthRepository';
import { PgClinicalRepository } from './repositories/postgres/PgClinicalRepository';
import { PgVaccineRepository } from './repositories/postgres/PgVaccineRepository';
import { PgCertificateRepository } from './repositories/postgres/PgCertificateRepository';
import { PgAuditRepository } from './repositories/postgres/PgAuditRepository';

// Services
import { ParentService } from './services/parent.service';
import { BirthService } from './services/birth.service';
import { IdentifierService } from './services/identifier.service';
import { PDFService } from './services/pdf.service';
import { SyncService } from './services/sync.service';
import { DraftService } from './services/draft.service';
import { ParentReviewService } from './services/parent-review.service';

// Controllers
import { ParentsController } from './controllers/parents.controller';
import { BirthsController } from './controllers/births.controller';
import { DashboardController } from './controllers/dashboard.controller';

// Routes
import { createParentRoutes } from './routes/parents.routes';
import { createBirthRoutes } from './routes/births.routes';
import { createGeoRoutes } from './routes/geo.routes';
import { createDashboardRoutes } from './routes/dashboard.routes';
import { createRecordsRoutes } from './routes/records.routes';
import { RecordsService } from './services/records.service';
import { createPublicRoutes } from './routes/public.routes';
import { createRegistryRoutes } from './routes/registry.routes';
import { RegistryService } from './services/registry.service';
import { createCertificateRoutes } from './routes/certificates.routes';
import { CorrectionService } from './services/correction.service';

/**
 * Crée et configure l'application Express.
 * Tous les composants sont instanciés ici (injection de dépendances manuelle).
 */
export function createApp() {
  const app = express();

  // Behind the reverse proxy: take the client IP from X-Forwarded-For when the request
  // comes from this machine, so rate limits and audit logs see real clients.
  app.set('trust proxy', 'loopback');
  const db = getDatabase();

  // ── Repositories ──────────────────────────────────────────────────────────
  const parentRepo = new PgParentRepository(db);
  const childRepo = new PgChildRepository(db);
  const birthRepo = new PgBirthRepository(db);
  const clinicalRepo = new PgClinicalRepository(db);
  const vaccineRepo = new PgVaccineRepository(db);
  const certRepo = new PgCertificateRepository(db);
  const auditRepo = new PgAuditRepository(db);

  // ── Services ─────────────────────────────────────────────────────────────
  const parentService = new ParentService(parentRepo, auditRepo);
  const identifierService = new IdentifierService();
  const pdfService = new PDFService(birthRepo, childRepo, parentRepo, certRepo);
  const birthService = new BirthService(birthRepo, childRepo, certRepo, auditRepo, identifierService);

  // ── Controllers ──────────────────────────────────────────────────────────
  const parentsController = new ParentsController(parentService, new ParentReviewService(db));
  const syncService = new SyncService(db, pdfService);
  const draftService = new DraftService(db, pdfService);
  const birthsController = new BirthsController(birthService, pdfService, certRepo, syncService, draftService);
  const dashboardController = new DashboardController();

  // ── Middleware globaux ───────────────────────────────────────────────────

  // Sécurité HTTP headers
  app.use(helmet({
    crossOriginEmbedderPolicy: false, // Pour le PDF viewer
  }));

  // CORS
  app.use(cors({
    origin: config.cors.allowedOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  }));

  // Rate limiting global
  app.use(rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 300, // 300 requêtes par IP
    message: { success: false, error: { message: 'Trop de requêtes. Veuillez réessayer dans quelques minutes.' } },
  }));

  // Parsing
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true }));

  // Audit automatique
  app.use(auditMiddleware);

  // ── Health check ─────────────────────────────────────────────────────────
  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'PDL-145T Backend',
      version: '0.1.0',
      timestamp: new Date().toISOString(),
      environment: config.nodeEnv,
    });
  });

  // ── Routes API ───────────────────────────────────────────────────────────
  // Public certificate verification (QR code): no sign-in.
  app.use('/api/public', createPublicRoutes());
  // Login, refresh and logout are served by the Administration service (/api/auth).
  app.use('/api/parents', createParentRoutes(parentsController));
  app.use('/api/births', createBirthRoutes(birthsController));
  app.use('/api/geo', createGeoRoutes());
  app.use('/api/dashboard', createDashboardRoutes(dashboardController));
  app.use('/api/records', createRecordsRoutes(new RecordsService(db)));
  // Civil registrars: legal validation of the certificates of their territory or city.
  app.use('/api/registry', createRegistryRoutes(new RegistryService(db, pdfService), pdfService));
  // Clinics: acts refused by the registrar, corrected and sent back, or cancelled.
  app.use('/api/certificates', createCertificateRoutes(new CorrectionService(db, pdfService)));

  // ── Middleware d'erreur (doit être en dernier) ────────────────────────────
  app.use(notFoundMiddleware);
  app.use(errorMiddleware);

  return app;
}

// ── Point d'entrée ────────────────────────────────────────────────────────────
const app = createApp();

app.listen(config.port, config.host, () => {
  logger.info(`🚀 PDL-145T Backend démarré sur ${config.host}:${config.port}`);
  logger.info(`📊 Environnement : ${config.nodeEnv}`);
  logger.info(`🗄️  Base de données : PostgreSQL (${new URL(config.db.url).host})`);
  logger.info(`🌐 CORS autorisé : ${config.cors.allowedOrigins.join(', ')}`);
});

export default app;
// trigger restart
