-- Automatic bundle promotions the retailer applied to a cart (code, title, amount). The cart discount includes them.
ALTER TABLE carts ADD COLUMN IF NOT EXISTS promotions jsonb NOT NULL DEFAULT '[]';
