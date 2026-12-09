-- Update the catalog used by the landing page, checkout and admin panel.
-- Payment.amount is a historical snapshot and must remain unchanged.
UPDATE "Plan"
SET "priceUSDT" = 35.00,
    "description" = 'Full Pro access for 35 USD per month, paid with USDT.',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "slug" = 'pro-monthly';

UPDATE "Plan"
SET "priceUSDT" = 348.00,
    "description" = 'Full Pro access for 348 USD per year (29 USD/month), paid with USDT.',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "slug" = 'pro-yearly';
