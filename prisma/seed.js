require("dotenv").config();
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");

const prisma = new PrismaClient();

async function main() {
  const ownerEmail = String(process.env.OWNER_EMAIL || "").trim().toLowerCase();
  const ownerPass = String(process.env.OWNER_PASSWORD || "");

  if (ownerEmail && ownerPass) {
    if (ownerPass.length < 8) {
      throw new Error("OWNER_PASSWORD must be at least 8 characters");
    }
    const hash = await bcrypt.hash(ownerPass, 10);
    await prisma.user.upsert({
      where: { email: ownerEmail },
      update: {},
      create: {
        email: ownerEmail,
        password: hash,
        name: "Owner",
        role: "owner",
      },
    });
    console.log(`Admin account ready: ${ownerEmail}`);
  } else if (ownerEmail || ownerPass) {
    throw new Error("Set both OWNER_EMAIL and OWNER_PASSWORD, or neither of them");
  } else {
    console.log(
      "Skipping the admin account: OWNER_EMAIL and OWNER_PASSWORD are not set. Use `npm run owner:set -- <email> <password>` to create or reset the owner account."
    );
  }

  const whatsappNumber = String(process.env.WHATSAPP_NUMBER || "").replace(/\D/g, "");

  await prisma.settings.upsert({
    where: { id: "singleton" },
    update: {},
    create: {
      id: "singleton",
      ...(whatsappNumber ? { whatsappNumber } : {}),
      minOrder: 0,
      deliveryFee: 0,
      deliveryMode: "fixed",
      pickupEnabled: true,
      deliveryEnabled: true,
      pauseOrders: false,
    },
  });

  const menu = [
    {
      name: "لحوم",
      items: [
        ["برجر بلدي", 400, null],
        ["كفتة حاتي", 400, null],
        ["كفتة رز", 370, null],
        ["حواوشي", 370, null],
        ["كفتة داوود باشا", 390, null],
        ["سوسيس بلدي", 320, null],
      ],
    },
    {
      name: "فراخ",
      items: [
        ["وراك متبلة تندوري", 180, null],
        ["وراك بصل مكرمّل", 190, null],
        ["استربس", 300, null],
        ["بانيه", 300, null],
        ["بانيه جريل", 320, null],
        ["وراك شوية فحم", 180, null],
        ["شاورما فراخ", 280, null],
        ["فاهيتا فراخ", 280, null],
        ["شيش طاووق", 300, null],
      ],
    },
    {
      name: "مقبلات",
      items: [
        ["سمبوسة لحمة", 150, "15 قطعة"],
        ["سمبوسة جبنة", 100, "15 قطعة"],
        ["كبيبة", 90, "ربع كيلو"],
      ],
    },
    {
      name: "معجنات",
      items: [
        ["ميني بيتزا", 160, null],
        ["كويكيز", 220, null],
        ["قرص شاي", 160, null],
      ],
    },
    {
      name: "محاشي",
      items: [
        ["ورق عنب", 160, null],
        ["كرنب", 120, null],
        ["باذنجان", 120, null],
        ["كوسة", 120, null],
        ["فلفل", 120, null],
        ["بصل", 85, null],
        ["مشكل محاشي", 120, null],
      ],
    },
    {
      name: "صواني",
      items: [
        ["مكرونة بشاميل", 280, null],
        ["جلاش لحمة", 240, null],
        ["جلاش جبنة", 200, null],
        ["جلاش بسطرمة وجبن", 220, null],
        ["صينية رقاق", 260, null],
      ],
    },
    {
      name: "تجهيزات المحشي",
      items: [
        ["كرنب كيلو", 100, "كيلو"],
        ["ورق عنب نص كيلو", 75, "نص كيلو"],
        ["باذنجان مقور", 40, null],
        ["كوسة", 60, null],
        ["فلفل", 60, null],
      ],
    },
    {
      name: "فطائر",
      items: [
        ["فطيرة شرقي سمن وجبنة", 175, null],
        ["فطير مشلتت كبير سمن بلدي", 220, null],
        ["فطير مشلتت وسط سمن بلدي", 180, null],
      ],
    },
    {
      name: "خضار فريش وأسماك",
      items: [
        ["خضار فريش", null, null],
        ["أسماك", null, null],
      ],
    },
  ];

  for (let categoryIndex = 0; categoryIndex < menu.length; categoryIndex += 1) {
    const categoryData = menu[categoryIndex];
    const existing = await prisma.category.findFirst({ where: { name: categoryData.name } });
    let category = existing;
    if (!category) {
      category = await prisma.category.create({
        data: { name: categoryData.name, sortOrder: categoryIndex, visible: true },
      });
    }
    for (let itemIndex = 0; itemIndex < categoryData.items.length; itemIndex += 1) {
      const [name, price, unit] = categoryData.items[itemIndex];
      const priceToday = price === null;
      const found = await prisma.item.findFirst({
        where: { name, categoryId: category.id },
      });
      if (!found) {
        await prisma.item.create({
          data: {
            name,
            price: priceToday ? null : price,
            priceToday,
            unit,
            categoryId: category.id,
            visible: true,
            soldOut: false,
            sortOrder: itemIndex,
          },
        });
      }
    }
  }

  console.log("Seed done");
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
