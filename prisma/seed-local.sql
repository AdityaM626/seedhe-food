BEGIN;

INSERT INTO "Canteen" ("id", "name", "slug")
VALUES ('kengeri-north-canteen', 'North Canteen', 'north-canteen'),
       ('kengeri-south-canteen', 'South Canteen', 'south-canteen')
ON CONFLICT ("slug") DO NOTHING;

INSERT INTO "MenuCategory" ("id", "canteenId", "slug", "name", "position")
SELECT 'local-category-' || md5(canteen."id" || ':' || fixture.slug),
       canteen."id", fixture.slug, fixture.name, fixture.position
FROM (VALUES
    ('north-canteen', 'meals', 'Meals', 0),
    ('north-canteen', 'drinks', 'Drinks', 1),
    ('south-canteen', 'breakfast', 'Breakfast', 0),
    ('south-canteen', 'snacks', 'Snacks', 1)
) AS fixture(canteen_slug, slug, name, position)
JOIN "Canteen" AS canteen ON canteen."slug" = fixture.canteen_slug
ON CONFLICT ("canteenId", "slug") DO NOTHING;

INSERT INTO "MenuItem" ("id", "categoryId", "slug", "name", "pricePaise", "soldOut", "position")
SELECT 'local-item-' || md5(category."id" || ':' || fixture.slug),
       category."id", fixture.slug, fixture.name, fixture.paise, fixture.sold_out, fixture.position
FROM (VALUES
    ('north-canteen', 'meals', 'veg-thali', 'Veg Thali', 9500, false, 0),
    ('north-canteen', 'meals', 'paneer-wrap', 'Paneer Wrap', 8500, true, 1),
    ('north-canteen', 'drinks', 'lime-soda', 'Fresh Lime Soda', 3500, false, 0),
    ('south-canteen', 'breakfast', 'masala-dosa', 'Masala Dosa', 6500, false, 0),
    ('south-canteen', 'breakfast', 'idli-sambar', 'Idli Sambar', 4500, false, 1),
    ('south-canteen', 'snacks', 'veg-puff', 'Veg Puff', 3000, false, 0)
) AS fixture(canteen_slug, category_slug, slug, name, paise, sold_out, position)
JOIN "Canteen" AS canteen ON canteen."slug" = fixture.canteen_slug
JOIN "MenuCategory" AS category ON category."canteenId" = canteen."id" AND category."slug" = fixture.category_slug
ON CONFLICT ("categoryId", "slug") DO NOTHING;

COMMIT;
