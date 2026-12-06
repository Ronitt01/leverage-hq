-- Stop-loss and target orders: sell-side triggers that protect a position and stay open across days.
alter table public.market_orders drop constraint market_orders_type_check;
alter table public.market_orders add constraint market_orders_type_check check (type in ('market', 'limit', 'stop', 'target'));
