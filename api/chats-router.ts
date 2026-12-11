import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { and, eq, ne, like, or } from "drizzle-orm";
import { createRouter, authedQuery } from "./middleware";
import { getDb } from "./queries/connection";
import { chatMembers, chats, messages, profiles } from "@db/schema";
import {
  getChatMembers,
  getLastMessage,
  getMembership,
  getProfilesByIds,
  getUnreadCount,
  touchChat,
} from "./queries/telechat";

const directKey = (a: number, b: number) => [a, b].sort((x, y) => x - y).join(":");

async function buildChatListItem(m: typeof chatMembers.$inferSelect, userId: number) {
  const chat = await getDb().query.chats.findFirst({ where: eq(chats.id, m.chatId) });
  if (!chat) return null;
  const lastMessage = await getLastMessage(chat.id);
  const unread = await getUnreadCount(chat.id, userId, m.lastReadMessageId);
  let peer: typeof profiles.$inferSelect | null = null;
  let membersCount = 0;
  if (chat.type === "direct") {
    const members = await getDb()
      .select()
      .from(chatMembers)
      .where(and(eq(chatMembers.chatId, chat.id), ne(chatMembers.userId, userId)));
    if (members[0]) {
      peer = (await getProfilesByIds([members[0].userId]))[0] ?? null;
    }
  } else {
    const members = await getChatMembers(chat.id);
    membersCount = members.length;
  }
  const lastSender = lastMessage
    ? (await getProfilesByIds([lastMessage.senderId]))[0] ?? null
    : null;
  return { chat, membership: m, lastMessage, lastSender, unread, peer, membersCount };
}

export const chatsRouter = createRouter({
  list: authedQuery.query(async ({ ctx }) => {
    const memberships = await getDb()
      .select()
      .from(chatMembers)
      .where(and(eq(chatMembers.userId, ctx.user.id), eq(chatMembers.cleared, false)));
    const items = (
      await Promise.all(memberships.map((m) => buildChatListItem(m, ctx.user.id)))
    ).filter((x): x is NonNullable<typeof x> => x !== null);
    items.sort((a, b) => {
      if (a.membership.pinned !== b.membership.pinned) return a.membership.pinned ? -1 : 1;
      return (
        new Date(b.chat.lastMessageAt).getTime() - new Date(a.chat.lastMessageAt).getTime()
      );
    });
    return items;
  }),

  searchPublicChannels: authedQuery
    .input(z.object({ query: z.string().min(2).max(64) }))
    .query(async ({ ctx, input }) => {
      const term = `%${input.query.trim().replace(/[%_]/g, "")}%`;
      const rows = await getDb()
        .select()
        .from(chats)
        .where(
          and(
            eq(chats.type, "channel"),
            eq(chats.isPublic, true),
            or(
              like(chats.title, term),
              like(chats.username, term),
              like(chats.description, term),
            ),
          ),
        )
        .limit(30);
      const result = await Promise.all(
        rows.map(async (chat) => {
          const members = await getChatMembers(chat.id);
          const membership = await getMembership(chat.id, ctx.user.id);
          return {
            chat,
            membersCount: members.length,
            isMember: !!membership,
          };
        }),
      );
      return result;
    }),

  joinChannel: authedQuery
    .input(z.object({ chatId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const channel = await getDb().query.chats.findFirst({
        where: and(eq(chats.id, input.chatId), eq(chats.type, "channel")),
      });
      if (!channel || !channel.isPublic)
        throw new TRPCError({ code: "NOT_FOUND", message: "Открытый канал не найден" });
      const existing = await getMembership(channel.id, ctx.user.id);
      if (existing) {
        await getDb()
          .update(chatMembers)
          .set({ cleared: false, archived: false })
          .where(and(eq(chatMembers.chatId, channel.id), eq(chatMembers.userId, ctx.user.id)));
        return { chatId: channel.id };
      }
      await getDb().insert(chatMembers).values({
        chatId: channel.id,
        userId: ctx.user.id,
        role: "member",
      });
      return { chatId: channel.id };
    }),

  createDirect: authedQuery
    .input(z.object({ userId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      if (input.userId === ctx.user.id)
        throw new TRPCError({ code: "BAD_REQUEST", message: "Нельзя создать чат с собой" });
      const peer = (await getProfilesByIds([input.userId]))[0];
      if (!peer) throw new TRPCError({ code: "NOT_FOUND", message: "Пользователь не найден" });
      const key = directKey(ctx.user.id, input.userId);
      const existing = await getDb().query.chats.findFirst({
        where: eq(chats.directKey, key),
      });
      if (existing) {
        // restore for current user if previously cleared
        await getDb()
          .update(chatMembers)
          .set({ cleared: false })
          .where(and(eq(chatMembers.chatId, existing.id), eq(chatMembers.userId, ctx.user.id)));
        return { chatId: existing.id };
      }
      const [{ id }] = await getDb()
        .insert(chats)
        .values({ type: "direct", directKey: key, createdById: ctx.user.id })
        .$returningId();
      await getDb().insert(chatMembers).values([
        { chatId: id, userId: ctx.user.id, role: "member" },
        { chatId: id, userId: input.userId, role: "member" },
      ]);
      return { chatId: id };
    }),

  createGroup: authedQuery
    .input(
      z.object({
        title: z.string().min(1).max(96),
        memberIds: z.array(z.number()).max(200).default([]),
        avatarKey: z.string().max(255).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const [{ id }] = await getDb()
        .insert(chats)
        .values({
          type: "group",
          title: input.title.trim(),
          avatarKey: input.avatarKey,
          createdById: ctx.user.id,
        })
        .$returningId();
      const uniq = [...new Set(input.memberIds.filter((u) => u !== ctx.user.id))];
      await getDb()
        .insert(chatMembers)
        .values([
          { chatId: id, userId: ctx.user.id, role: "owner" },
          ...uniq.map((u) => ({ chatId: id, userId: u, role: "member" as const })),
        ]);
      await getDb().insert(messages).values({
        chatId: id,
        senderId: ctx.user.id,
        kind: "system",
        body: `Группа «${input.title.trim()}» создана`,
      });
      return { chatId: id };
    }),

  createChannel: authedQuery
    .input(
      z.object({
        title: z.string().min(1).max(96),
        username: z.string().regex(/^[a-zA-Z0-9_]{3,32}$/).optional(),
        description: z.string().max(280).default(""),
        isPublic: z.boolean().default(true),
        avatarKey: z.string().max(255).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const username = input.username?.trim().toLowerCase();
      if (input.isPublic && !username)
        throw new TRPCError({ code: "BAD_REQUEST", message: "Для открытого канала нужен username" });
      if (username) {
        const exists = await getDb().query.chats.findFirst({
          where: eq(chats.username, username),
        });
        if (exists)
          throw new TRPCError({ code: "CONFLICT", message: "Этот username уже занят" });
      }
      const [{ id }] = await getDb()
        .insert(chats)
        .values({
          type: "channel",
          title: input.title.trim(),
          username: input.isPublic ? username ?? null : null,
          description: input.description.trim(),
          isPublic: input.isPublic,
          avatarKey: input.avatarKey,
          createdById: ctx.user.id,
        })
        .$returningId();
      await getDb().insert(chatMembers).values({
        chatId: id,
        userId: ctx.user.id,
        role: "owner",
      });
      await getDb().insert(messages).values({
        chatId: id,
        senderId: ctx.user.id,
        kind: "system",
        body: `Канал «${input.title.trim()}» создан`,
      });
      return { chatId: id };
    }),

  info: authedQuery
    .input(z.object({ chatId: z.number() }))
    .query(async ({ ctx, input }) => {
      const me = await getMembership(input.chatId, ctx.user.id);
      if (!me) throw new TRPCError({ code: "FORBIDDEN" });
      const chat = await getDb().query.chats.findFirst({
        where: eq(chats.id, input.chatId),
      });
      if (!chat) throw new TRPCError({ code: "NOT_FOUND" });
      const members = await getChatMembers(chat.id);
      let peer: typeof profiles.$inferSelect | null = null;
      if (chat.type === "direct") {
        const other = members.find((m) => m.userId !== ctx.user.id);
        if (other?.userId) peer = (await getProfilesByIds([other.userId]))[0] ?? null;
      }
      return { chat, members, me, peer };
    }),

  updateGroup: authedQuery
    .input(
      z.object({
        chatId: z.number(),
        title: z.string().min(1).max(96).optional(),
        avatarKey: z.string().max(255).nullable().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const me = await getMembership(input.chatId, ctx.user.id);
      if (!me || (me.role !== "owner" && me.role !== "admin"))
        throw new TRPCError({ code: "FORBIDDEN" });
      const patch: Partial<typeof chats.$inferInsert> = {};
      if (input.title) patch.title = input.title.trim();
      if (input.avatarKey !== undefined) patch.avatarKey = input.avatarKey;
      await getDb().update(chats).set(patch).where(eq(chats.id, input.chatId));
      await touchChat(input.chatId);
      return { ok: true };
    }),

  addMembers: authedQuery
    .input(z.object({ chatId: z.number(), memberIds: z.array(z.number()).max(50) }))
    .mutation(async ({ ctx, input }) => {
      const me = await getMembership(input.chatId, ctx.user.id);
      if (!me) throw new TRPCError({ code: "FORBIDDEN" });
      const chat = await getDb().query.chats.findFirst({
        where: eq(chats.id, input.chatId),
      });
      if (!chat || (chat.type !== "group" && chat.type !== "channel"))
        throw new TRPCError({ code: "BAD_REQUEST", message: "Не группа или канал" });
      if (chat.type === "channel" && me.role !== "owner" && me.role !== "admin")
        throw new TRPCError({ code: "FORBIDDEN", message: "Добавлять подписчиков может только администратор канала" });
      const existing = await getChatMembers(input.chatId);
      const existingIds = new Set(existing.map((m) => m.userId));
      const fresh = input.memberIds.filter((u) => !existingIds.has(u));
      if (fresh.length) {
        await getDb()
          .insert(chatMembers)
          .values(fresh.map((u) => ({ chatId: input.chatId, userId: u, role: "member" as const })));
        const profs = await getProfilesByIds(fresh);
        const meProfile = (await getProfilesByIds([ctx.user.id]))[0];
        await getDb().insert(messages).values({
          chatId: input.chatId,
          senderId: ctx.user.id,
          kind: "system",
          body: `${meProfile?.displayName ?? "Пользователь"} добавил(а): ${profs
            .map((p) => p.displayName)
            .join(", ")}`,
        });
        await touchChat(input.chatId);
      }
      return { added: fresh.length };
    }),

  setFlags: authedQuery
    .input(
      z.object({
        chatId: z.number(),
        pinned: z.boolean().optional(),
        muted: z.boolean().optional(),
        archived: z.boolean().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const me = await getMembership(input.chatId, ctx.user.id);
      if (!me) throw new TRPCError({ code: "FORBIDDEN" });
      const patch: Partial<typeof chatMembers.$inferInsert> = {};
      if (input.pinned !== undefined) patch.pinned = input.pinned;
      if (input.muted !== undefined) patch.muted = input.muted;
      if (input.archived !== undefined) {
        patch.archived = input.archived;
        if (input.archived) patch.pinned = false;
      }
      await getDb()
        .update(chatMembers)
        .set(patch)
        .where(and(eq(chatMembers.chatId, input.chatId), eq(chatMembers.userId, ctx.user.id)));
      return { ok: true };
    }),

  /** hide chat from own list (direct: keep row; group: leave if requested) */
  remove: authedQuery
    .input(z.object({ chatId: z.number(), leave: z.boolean().default(false) }))
    .mutation(async ({ ctx, input }) => {
      const me = await getMembership(input.chatId, ctx.user.id);
      if (!me) throw new TRPCError({ code: "FORBIDDEN" });
      if (input.leave) {
        await getDb()
          .delete(chatMembers)
          .where(and(eq(chatMembers.chatId, input.chatId), eq(chatMembers.userId, ctx.user.id)));
      } else {
        await getDb()
          .update(chatMembers)
          .set({ cleared: true, pinned: false, archived: false })
          .where(and(eq(chatMembers.chatId, input.chatId), eq(chatMembers.userId, ctx.user.id)));
      }
      return { ok: true };
    }),

  markRead: authedQuery
    .input(z.object({ chatId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const me = await getMembership(input.chatId, ctx.user.id);
      if (!me) throw new TRPCError({ code: "FORBIDDEN" });
      const last = await getLastMessage(input.chatId);
      await getDb()
        .update(chatMembers)
        .set({ lastReadMessageId: last?.id ?? 0 })
        .where(and(eq(chatMembers.chatId, input.chatId), eq(chatMembers.userId, ctx.user.id)));
      return { ok: true };
    }),
});
