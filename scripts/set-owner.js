require("dotenv").config();
const bcrypt = require("bcryptjs");
const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

function stop(message) {
  console.error(message);
  process.exit(1);
}

async function main() {
  const email = String(process.argv[2] || "").trim().toLowerCase();
  const password = String(process.argv[3] || "");
  if (!email || !password) {
    stop("Usage: npm run owner:set -- <email> <password>");
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    stop(`"${email}" is not a valid email address`);
  }
  if (password.length < 8) {
    stop("The password must be at least 8 characters long");
  }
  if (password.length > 128) {
    stop("The password must be 128 characters or fewer");
  }

  const hash = await bcrypt.hash(password, 10);
  const existing = await prisma.user.findUnique({ where: { email } });
  const user = await prisma.user.upsert({
    where: { email },
    update: { password: hash, role: "owner", tokenVersion: { increment: 1 } },
    create: { email, password: hash, name: "Owner", role: "owner" },
  });

  if (existing) {
    console.log(`Owner password reset for ${user.email}`);
    console.log("Any session already open on this account is signed out now.");
  } else {
    console.log(`Owner account created for ${user.email}`);
  }
  console.log("Log in at /login-admin with this email and password.");
}

main()
  .catch((error) => {
    console.error(error && error.message ? error.message : error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
