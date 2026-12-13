// Test data for SE 2240 Formative 1 (subteam 2B). Local test database only.
// Run from backend/:  npm run seed
// It wipes products, stock, sales and the audit log, then recreates them.
// Re-run it on the day you test: expiry dates are relative to today (Manila).
import "dotenv/config";
import * as bcrypt from "bcrypt";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { Category, Role } from "../src/generated/prisma/enums";

const url = process.env.DATABASE_POOLED_URL ?? "";
const ownerPassword = process.env.SEED_OWNER_PASSWORD ?? "";
const staffPassword = process.env.SEED_STAFF_PASSWORD ?? "";

// never touch a remote (production) database
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
  throw new Error("Refusing to seed: DATABASE_POOLED_URL is not a local database.");
}
if (ownerPassword.length < 8 || staffPassword.length < 8) {
  throw new Error("Set SEED_OWNER_PASSWORD and SEED_STAFF_PASSWORD (8+ chars) in backend/.env.");
}

// the Stocks screen saves a date as midnight UTC of that day, so do the same
const manilaToday = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
const day = (offset: number) => {
  const d = new Date(`${manilaToday}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d;
};

const products: {
  name: string;
  genericName: string;
  category: Category;
  price: string;
  batches: { batchNumber: string; quantity: number; expiryDate: Date }[];
}[] = [
  {
    // earliest-expiry-first: expired batch must be skipped, then EARLY before LATE
    name: "Biogesic 500mg", genericName: "Paracetamol", category: Category.ANALGESICS, price: "5.50",
    batches: [
      { batchNumber: "BIO-OLD", quantity: 5, expiryDate: day(-1) },
      { batchNumber: "BIO-EARLY", quantity: 10, expiryDate: day(60) },
      { batchNumber: "BIO-LATE", quantity: 50, expiryDate: day(180) },
    ],
  },
  {
    name: "Amoxil 500mg", genericName: "Amoxicillin", category: Category.ANTIBIOTICS, price: "12.75",
    batches: [{ batchNumber: "AMX-1", quantity: 30, expiryDate: day(365) }],
  },
  {
    // only an expired batch: shows "Expired"
    name: "Zyrtec 10mg", genericName: "Cetirizine", category: Category.ANTIHISTAMINES, price: "8.00",
    batches: [{ batchNumber: "ZYR-OLD", quantity: 20, expiryDate: day(-1) }],
  },
  {
    // expiry boundary: expires today
    name: "Ceelin 500mg", genericName: "Ascorbic Acid", category: Category.VITAMINS, price: "3.25",
    batches: [{ batchNumber: "CEE-TODAY", quantity: 15, expiryDate: day(0) }],
  },
  {
    // expiry boundary: expires tomorrow
    name: "Claritin 10mg", genericName: "Loratadine", category: Category.ANTIHISTAMINES, price: "9.50",
    batches: [{ batchNumber: "CLA-TMRW", quantity: 15, expiryDate: day(1) }],
  },
  {
    // zero units: shows "Out of stock"
    name: "Losec 20mg", genericName: "Omeprazole", category: Category.ANTACIDS, price: "15.00",
    batches: [{ batchNumber: "LOS-1", quantity: 0, expiryDate: day(200) }],
  },
  {
    // small batch for quantity boundaries (3 available)
    name: "Hemarate FA", genericName: "Ferrous Sulfate", category: Category.SUPPLEMENTS, price: "4.00",
    batches: [{ batchNumber: "HEM-1", quantity: 3, expiryDate: day(300) }],
  },
];

async function main() {
  const pool = new Pool({ connectionString: url });
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

  await prisma.$transaction([
    prisma.auditLog.deleteMany(),
    prisma.transactionItem.deleteMany(),
    prisma.transaction.deleteMany(),
    prisma.stock.deleteMany(),
    prisma.product.deleteMany(),
  ]);

  const accounts = [
    { name: "Test Owner", email: "owner@pharmama.test", role: Role.OWNER, password: ownerPassword },
    { name: "Test Staff", email: "staff@pharmama.test", role: Role.STAFF, password: staffPassword },
  ];
  for (const { password, ...a } of accounts) {
    const hashedPassword = await bcrypt.hash(password, 10);
    // reset role, password and isActive on every run
    await prisma.user.upsert({
      where: { email: a.email },
      update: { ...a, hashedPassword, isActive: true },
      create: { ...a, hashedPassword },
    });
  }

  for (const { batches, ...p } of products) {
    await prisma.product.create({ data: { ...p, stocks: { create: batches } } });
  }

  console.log(`Seeded ${accounts.length} accounts and ${products.length} products (today in Manila: ${manilaToday}).`);
  await prisma.$disconnect();
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
