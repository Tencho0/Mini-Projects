-- „Профил“, „Моите курсове“ и екранът на човек търсят по човек. Без индекс всяко отваряне чете всички заявки.
CREATE INDEX orders_customer ON orders(customer_id);
-- Необработените откази по код: за повторно изпратен отказ и за „Днес“.
CREATE INDEX withdrawals_open ON withdrawals(order_code) WHERE handled_at IS NULL;
