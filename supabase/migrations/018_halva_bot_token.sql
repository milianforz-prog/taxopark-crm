-- Replace the rejected Halva bot token. 017 may already be applied.
insert into private.settings (key, value)
values ('halva_bot_token', '9154831066:AAHqpDPRbF2tMHNKwweLp9RxTJw_K9YLLmA')
on conflict (key) do update set value = excluded.value;
