const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");

const prisma = new PrismaClient();

async function main() {
  const ownerEmail = process.env.OWNER_EMAIL || "owner@morikaa.com";
  const ownerPass = process.env.OWNER_PASSWORD || "Morikaa@2026";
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

  await prisma.settings.upsert({
    where: { id: "singleton" },
    update: {},
    create: {
      id: "singleton",
      whatsappNumber: "201272642615",
      minOrder: 0,
      deliveryFee: 0,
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
        ["فطير مشلتت كبير سمن بلدي", 220, "كبير"],
        ["فطير مشلتت وسط سمن بلدي", 180, "وسط"],
      ],
    },
    {
      name: "خضار فريش وأسماك",
      items: [
        ["خضار فريش", null, "حسب سعر اليوم"],
        ["أسماك", null, "حسب سعر اليوم"],
      ],
    },
  ];

  for (let ci = 0; ci < menu.length; ci++) {
    const cat = menu[ci];
    const existing = await prisma.category.findFirst({ where: { name: cat.name } });
    let category = existing;
    if (!category) {
      category = await prisma.category.create({
        data: { name: cat.name, sortOrder: ci, visible: true },
      });
    }
    for (let ii = 0; ii < cat.items.length; ii++) {
      const [name, price, unit] = cat.items[ii];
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
            sortOrder: ii,
          },
        });
      }
    }
  }

  console.log("Seed done");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });