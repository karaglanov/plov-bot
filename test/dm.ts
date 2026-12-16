// Личка владельца: бот слушает только владельца, пишет пост по просьбе «сделай пост», публикует в канал, сам черновики не присылает.
process.env.TELEGRAM_BOT_TOKEN = "123:TEST";
process.env.MOCK_CLAUDE = "1";
process.env.CHANNEL = "@marketing_plov";
process.env.POST_DAYS = "0,1,2,3,4,5,6";
delete process.env.AUTO_DRAFTS;

const sent: { method: string; p: any }[] = [];
let nextId = 5000;
(globalThis as any).fetch = async (url: string, init: any) => {
  const method = String(url).split("/").pop()!;
  const p = init?.body ? JSON.parse(init.body) : {};
  sent.push({ method, p });
  let result: any = true;
  if (method === "getMe") result = { id: 999, username: "plov_test_bot" };
  else if (method === "getChatMember") result = { status: "administrator", can_post_messages: true };
  else if (method === "sendMessage" || method === "sendPhoto") result = { message_id: nextId++, chat: { id: p.chat_id } };
  return { ok: true, status: 200, json: async () => ({ ok: true, result }) } as any;
};

import assert from "node:assert";
import { eveningJob, handleUpdate } from "../lib/flow";
import { getConfig, getDraft, list, patchConfig } from "../lib/store";

const GROUP = -100500, AMET = 1, YANA = 2, CH = -100900;
let uid = 1, mid = 10;
const dm = (from: number, o: any) => ({ update_id: uid++, message: { message_id: mid++, date: Math.floor(Date.now() / 1000), chat: { id: from, type: "private" }, from: { id: from, first_name: from === AMET ? "Amet" : "Яна" }, ...o } });
const grp = (from: number, o: any) => ({ update_id: uid++, message: { message_id: mid++, date: Math.floor(Date.now() / 1000), chat: { id: GROUP, type: "supergroup" }, from: { id: from, first_name: "x" }, ...o } });
const lastOf = (m: string) => [...sent].reverse().find((s) => s.method === m)!;

(async () => {
  await patchConfig({ ownerId: AMET, ownerName: "khan", adminChat: GROUP, draftsThread: 7, ideaThreads: [5], baseUrl: "https://plov.example" });

  // 1. чужой человек в личке: тишина
  let n = sent.length;
  await handleUpdate(dm(YANA, { text: "сделай пост" }));
  assert.equal(sent.length, n);

  // 2. владелец пишет «сделай пост про …»: бот переезжает в личку и пишет черновик
  await handleUpdate(dm(AMET, { text: "сделай пост про отзывы" }));
  let cfg = await getConfig();
  assert.equal(cfg.adminChat, AMET); assert.equal(cfg.ideasChat, GROUP); assert.equal(cfg.draftsThread, undefined);
  const control = [...sent].reverse().find((s) => s.method === "sendMessage" && s.p.reply_markup)!;
  if (!control) console.log(sent.map((s) => s.method + " " + JSON.stringify(s.p).slice(0, 200)).join("\n"));
  assert.equal(control.p.chat_id, AMET);
  assert.match(control.p.text, /Черновик/);
  const draftId = control.p.reply_markup.inline_keyboard[0][0].callback_data.split(":")[1];
  const d = (await getDraft(draftId))!;
  assert.match(d.topic + d.html, /отзывы/);

  // 2б. просьба без темы: тему не выдумываем из слов-связок
  const { topicFromRequest } = await import("../lib/flow");
  assert.equal(topicFromRequest(" прямо на канал"), "");
  assert.equal(topicFromRequest(""), "");
  assert.equal(topicFromRequest(" сейчас пожалуйста"), "");
  assert.equal(topicFromRequest(" про отзывы в кафе"), "отзывы в кафе");
  assert.equal(topicFromRequest(" в канал на тему эффект якоря"), "эффект якоря");
  assert.equal(topicFromRequest(": якорение цен"), "якорение цен");
  let k = sent.length;
  await handleUpdate(dm(AMET, { text: "Сделай пост прямо на канал" }));
  let fresh = sent.slice(k);
  assert.ok(fresh.some((x) => x.method === "sendMessage" && /тему выберу сам/.test(x.p.text) && /сразу/.test(x.p.text)));
  // «на канал» публикует без одобрения
  assert.ok(fresh.some((x) => x.method === "sendMessage" && x.p.chat_id === "@marketing_plov"));
  assert.ok(fresh.some((x) => x.method === "sendMessage" && /Опубликовано/.test(x.p.text)));

  // время: разбор фраз (сейчас 16.12.2026 12:00 по Ташкенту = 07:00 UTC, среда)
  const { parseWhen, tickJob } = await import("../lib/flow");
  const NOW = Date.UTC(2026, 11, 16, 7, 0);
  const tk = (h: number, mi = 0, day = 16) => Math.floor((Date.UTC(2026, 11, day, h, mi) - 5 * 3600e3) / 1000);
  assert.equal(parseWhen(" в 15:00 про отзывы", NOW).at, tk(15));
  assert.equal(parseWhen(" в 15:00 про отзывы", NOW).rest, "про отзывы");
  assert.equal(parseWhen(" завтра в 10", NOW).at, tk(10, 0, 17));
  assert.equal(parseWhen(" в 9", NOW).at, tk(9, 0, 17)); // 9 уже прошло: завтра
  assert.equal(parseWhen(" в пятницу в 18:30", NOW).at, tk(18, 30, 18));
  assert.equal(parseWhen(" 20.12 в 9 вечера", NOW).at, tk(21, 0, 20));
  assert.equal(parseWhen(" через 2 часа", NOW).at, Math.floor(NOW / 1000) + 7200);
  assert.equal(parseWhen(" в субботу", NOW).at, tk(10, 0, 19));
  assert.equal(parseWhen(" прямо на канал", NOW).at, undefined);

  // пост на время: одобрен и ждёт, tick публикует, когда время пришло
  k = sent.length;
  await handleUpdate(dm(AMET, { text: "сделай пост через 1 час про якорение цен" }));
  fresh = sent.slice(k);
  assert.ok(fresh.some((x) => /выйдет/.test(x.p.text || "")));
  assert.ok(!fresh.some((x) => x.p.chat_id === "@marketing_plov"));
  assert.equal(await tickJob(), "нечего делать");
  const realNow = Date.now;
  Date.now = () => realNow() + 2 * 3600e3;
  assert.match(await tickJob(), /опубликован/);
  Date.now = realNow;

  // 3. обычная болтовня в личке: подсказка, без черновика
  await handleUpdate(dm(AMET, { text: "как дела" }));
  assert.match(lastOf("sendMessage").p.text, /сделай пост/);

  // 4. в группе бот молча собирает идеи и не слушает команды
  n = sent.filter((s) => s.method === "sendMessage").length;
  await handleUpdate(grp(YANA, { text: "идея про кофейни", is_topic_message: true, message_thread_id: 5 }));
  await handleUpdate(grp(AMET, { text: "/post", is_topic_message: true, message_thread_id: 7 }));
  assert.equal(sent.filter((s) => s.method === "sendMessage").length, n);
  assert.equal((await list<any>("ideas")).length, 1);

  // 5. кнопки работают только у владельца, 🚀 публикует в канал
  const press = (from: number, action: string) => handleUpdate({ update_id: uid++, callback_query: { id: "cq" + uid, from: { id: from }, data: `d:${draftId}:${action}` } });
  await press(YANA, "now");
  assert.match(lastOf("answerCallbackQuery").p.text, /только у владельца/);
  await press(AMET, "now"); // без картинки сначала предупреждает
  await press(AMET, "now");
  const pub = sent.filter((s) => s.method === "sendMessage" && s.p.chat_id === "@marketing_plov");
  assert.equal(pub.length, 3); // «на канал», «через 1 час» и эта кнопка
  assert.equal((await getDraft(draftId))!.status, "published");

  // 6. бота сделали админом канала: публикует уже по id канала
  await handleUpdate({ update_id: uid++, my_chat_member: { chat: { id: CH, type: "channel", title: "Маркетинговый плов", username: "marketing_plov" }, new_chat_member: { status: "administrator", can_post_messages: true } } });
  cfg = await getConfig();
  assert.equal(cfg.channelId, CH);
  assert.match(lastOf("sendMessage").p.text, /админ канала/);

  // 7. вечером черновики сами не приходят
  assert.doesNotMatch(await eveningJob(), /черновик/);

  console.log("ЛИЧКА ВЛАДЕЛЬЦА: ВСЕ ПРОВЕРКИ ПРОШЛИ");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
