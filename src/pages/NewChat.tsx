import { useRef, useState } from "react";
import { useNavigate } from "react-router";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  Camera,
  Check,
  Globe2,
  LockKeyhole,
  MessageCircle,
  Megaphone,
  Users,
} from "lucide-react";
import { trpc } from "@/providers/trpc";
import { Avatar } from "@/components/Avatar";
import { TcButton } from "@/components/TcButton";
import { TcInput, TcTextarea } from "@/components/TcInput";
import { fileToBase64 } from "@/lib/format";
import { cn } from "@/lib/utils";

type CreateMode = "choose" | "direct" | "group" | "channel";

export default function NewChat() {
  const navigate = useNavigate();
  const directory = trpc.profile.directory.useQuery(undefined, { staleTime: 30_000 });
  const [mode, setMode] = useState<CreateMode>("choose");
  const [selected, setSelected] = useState<number[]>([]);
  const [title, setTitle] = useState("");
  const [username, setUsername] = useState("");
  const [description, setDescription] = useState("");
  const [isPublic, setIsPublic] = useState(true);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const createDirect = trpc.chats.createDirect.useMutation({
    onSuccess: (r) => navigate(`/chat/${r.chatId}`, { replace: true }),
  });
  const createGroup = trpc.chats.createGroup.useMutation({
    onSuccess: (r) => navigate(`/chat/${r.chatId}`, { replace: true }),
    onError: (e) => setError(e.message),
  });
  const createChannel = trpc.chats.createChannel.useMutation({
    onSuccess: (r) => navigate(`/chat/${r.chatId}`, { replace: true }),
    onError: (e) => setError(e.message),
  });
  const upload = trpc.storage.upload.useMutation();
  const busy = createDirect.isPending || createGroup.isPending || createChannel.isPending || upload.isPending;

  const selectMode = (next: CreateMode) => {
    setError("");
    setMode(next);
  };

  const toggleMember = (userId: number) => {
    setSelected((prev) => prev.includes(userId)
      ? prev.filter((id) => id !== userId)
      : [...prev, userId]);
  };

  const uploadAvatar = async () => {
    if (!avatarFile) return undefined;
    const result = await upload.mutateAsync({
      name: avatarFile.name,
      contentBase64: await fileToBase64(avatarFile),
      contentType: avatarFile.type,
      folder: "avatars",
    });
    return result.key;
  };

  const makeGroup = async () => {
    setError("");
    if (!title.trim()) return setError("Укажите название группы");
    if (selected.length < 1) return setError("Добавьте хотя бы одного участника");
    try {
      const avatarKey = await uploadAvatar();
      createGroup.mutate({ title: title.trim(), memberIds: selected, avatarKey });
    } catch (e) {
      setError((e as Error).message || "Не удалось загрузить изображение");
    }
  };

  const makeChannel = async () => {
    setError("");
    if (!title.trim()) return setError("Укажите название канала");
    const cleanUsername = username.trim().replace(/^@/, "").toLowerCase();
    if (isPublic && !/^[a-z0-9_]{3,32}$/.test(cleanUsername)) {
      return setError("Username должен содержать 3–32 символа: латинские буквы, цифры или _");
    }
    try {
      const avatarKey = await uploadAvatar();
      createChannel.mutate({
        title: title.trim(),
        username: isPublic ? cleanUsername : undefined,
        description: description.trim(),
        isPublic,
        avatarKey,
      });
    } catch (e) {
      setError((e as Error).message || "Не удалось загрузить изображение");
    }
  };

  const resetForm = () => {
    setTitle("");
    setUsername("");
    setDescription("");
    setSelected([]);
    setAvatarFile(null);
    setAvatarPreview(null);
    setIsPublic(true);
    setError("");
  };

  const back = () => {
    if (mode === "choose") navigate(-1);
    else {
      resetForm();
      setMode("choose");
    }
  };

  const titleText = mode === "choose" ? "Создать" : mode === "direct" ? "Новый чат" : mode === "group" ? "Новая группа" : "Новый канал";

  return (
    <div className="relative flex h-full flex-col">
      <header className="relative z-10 flex items-center gap-3 px-4 pt-5 pb-4 safe-top">
        <button
          onClick={back}
          className="tcy-press flex h-10 w-10 shrink-0 items-center justify-center rounded-full tcy-card border tcy-line tcy-dim"
          aria-label="Назад"
        >
          <ArrowLeft size={19} />
        </button>
        <h1 className="flex-1 text-[20px] font-extrabold tcy-text">{titleText}</h1>
        {mode === "group" && selected.length > 0 && (
          <span className="text-[12px] font-bold tcy-accent">{selected.length} выбрано</span>
        )}
      </header>

      {mode === "choose" && (
        <div className="flex-1 overflow-y-auto no-scrollbar px-4 pb-28">
          <p className="px-1 pb-4 text-[13px] tcy-dim">Выберите, что хотите создать.</p>
          <div className="space-y-3">
            <CreateOption
              icon={<MessageCircle size={21} />}
              title="Личный чат"
              description="Начните переписку с пользователем."
              onClick={() => selectMode("direct")}
            />
            <CreateOption
              icon={<Users size={21} />}
              title="Группу"
              description="Общайтесь вместе с несколькими людьми."
              onClick={() => selectMode("group")}
            />
            <CreateOption
              icon={<Megaphone size={21} />}
              title="Канал"
              description="Публикуйте новости и сообщения для подписчиков."
              onClick={() => selectMode("channel")}
            />
          </div>
        </div>
      )}

      {mode === "direct" && (
        <div className="flex-1 overflow-y-auto no-scrollbar px-2 pb-28">
          <p className="px-3 py-2 text-[12px] font-bold uppercase tracking-[0.08em] tcy-faint">
            Выберите пользователя
          </p>
          {(directory.data ?? []).map((person) => (
            <button
              key={person.id}
              onClick={() => createDirect.mutate({ userId: person.userId })}
              disabled={busy}
              className="tcy-press flex w-full items-center gap-3.5 rounded-[18px] px-3 py-3 text-left"
            >
              <Avatar name={person.displayName} avatarKey={person.avatarKey} size={48} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-bold tcy-text">{person.displayName}</span>
                <span className="block text-[12px] tcy-faint">@{person.username}</span>
              </span>
              <MessageCircle size={18} className="tcy-accent" />
            </button>
          ))}
          {!directory.isLoading && (directory.data ?? []).length === 0 && (
            <p className="px-6 py-10 text-center text-[13px] tcy-dim">Пока нет других пользователей.</p>
          )}
        </div>
      )}

      {mode === "group" && (
        <>
          <div className="flex-1 overflow-y-auto no-scrollbar px-4 pb-4">
            <div className="mb-5 flex items-center gap-3.5 rounded-[22px] tcy-card border tcy-line p-3">
              <AvatarPicker preview={avatarPreview} onClick={() => fileRef.current?.click()} />
              <div className="min-w-0 flex-1">
                <label className="mb-1 block text-[11px] font-semibold tcy-faint">НАЗВАНИЕ ГРУППЫ</label>
                <TcInput value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Например, Друзья" maxLength={96} />
              </div>
            </div>
            <p className="px-1 pb-2 text-[12px] font-bold uppercase tracking-[0.08em] tcy-faint">Участники</p>
            {(directory.data ?? []).map((person) => {
              const active = selected.includes(person.userId);
              return (
                <button
                  key={person.id}
                  onClick={() => toggleMember(person.userId)}
                  className={cn("tcy-press flex w-full items-center gap-3 rounded-[18px] px-3 py-2.5 text-left", active && "tcy-card")}
                >
                  <Avatar name={person.displayName} avatarKey={person.avatarKey} size={44} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-bold tcy-text">{person.displayName}</span>
                    <span className="block text-[12px] tcy-faint">@{person.username}</span>
                  </span>
                  <span className={cn("flex h-6 w-6 items-center justify-center rounded-full border-2", active ? "border-[color:var(--tcy-accent)] tcy-accent-bg" : "tcy-line")}>
                    {active && <Check size={14} color="var(--tcy-on-accent)" strokeWidth={3} />}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="relative z-10 px-4 pb-7 pt-2 safe-bottom">
            {error && <p className="mb-2 text-[12px] font-semibold tcy-danger">{error}</p>}
            <TcButton size="lg" loading={busy} disabled={!title.trim() || selected.length === 0} onClick={() => void makeGroup()}>
              <Users size={18} /> Создать группу
            </TcButton>
          </div>
        </>
      )}

      {mode === "channel" && (
        <>
          <div className="flex-1 overflow-y-auto no-scrollbar px-4 pb-6">
            <div className="mb-5 flex items-center gap-3.5 rounded-[22px] tcy-card border tcy-line p-3">
              <AvatarPicker preview={avatarPreview} onClick={() => fileRef.current?.click()} />
              <div className="min-w-0 flex-1">
                <label className="mb-1 block text-[11px] font-semibold tcy-faint">НАЗВАНИЕ КАНАЛА</label>
                <TcInput value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Название канала" maxLength={96} />
              </div>
            </div>
            <div className="space-y-4">
              <div>
                <label className="mb-2 block text-[12px] font-semibold tcy-dim">Описание</label>
                <TcTextarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="О чём этот канал" rows={3} maxLength={280} />
              </div>
              <div>
                <label className="mb-2 block text-[12px] font-semibold tcy-dim">Ссылка канала</label>
                <div className="flex items-center rounded-[17px] tcy-card border tcy-line px-3">
                  <span className="text-[13px] tcy-faint">t.me/</span>
                  <input
                    value={username}
                    onChange={(e) => setUsername(e.target.value.replace(/^@/, "").replace(/[^a-zA-Z0-9_]/g, "").toLowerCase())}
                    placeholder="channel_name"
                    maxLength={32}
                    disabled={!isPublic}
                    className="h-11 min-w-0 flex-1 bg-transparent px-1 text-[14px] tcy-text outline-none placeholder:text-[color:var(--tcy-faint)] disabled:opacity-40"
                  />
                </div>
                <p className="mt-1.5 text-[11px] tcy-faint">Для открытого канала нужен уникальный username.</p>
              </div>
              <div>
                <label className="mb-2 block text-[12px] font-semibold tcy-dim">Тип канала</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => setIsPublic(true)}
                    className={cn("flex items-center gap-2 rounded-[17px] border px-3 py-3 text-left", isPublic ? "tcy-channel-choice-active" : "tcy-card tcy-line")}
                  >
                    <Globe2 size={17} />
                    <span className="text-[12px] font-bold">Открытый</span>
                  </button>
                  <button
                    onClick={() => setIsPublic(false)}
                    className={cn("flex items-center gap-2 rounded-[17px] border px-3 py-3 text-left", !isPublic ? "tcy-channel-choice-active" : "tcy-card tcy-line")}
                  >
                    <LockKeyhole size={17} />
                    <span className="text-[12px] font-bold">Приватный</span>
                  </button>
                </div>
                <p className="mt-2 text-[11px] leading-relaxed tcy-faint">
                  {isPublic
                    ? "Открытый канал можно найти через поиск и подписаться."
                    : "Приватный канал не отображается в поиске. Добавлять подписчиков сможет владелец."}
                </p>
              </div>
            </div>
          </div>
          <div className="relative z-10 px-4 pb-7 pt-2 safe-bottom">
            {error && <p className="mb-2 text-[12px] font-semibold tcy-danger">{error}</p>}
            <TcButton size="lg" loading={busy} disabled={!title.trim()} onClick={() => void makeChannel()}>
              <Megaphone size={18} /> Создать канал
            </TcButton>
          </div>
        </>
      )}

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            setAvatarFile(file);
            setAvatarPreview(URL.createObjectURL(file));
          }
        }}
      />
    </div>
  );
}

function CreateOption({
  icon,
  title,
  description,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  onClick: () => void;
}) {
  return (
    <motion.button
      whileTap={{ scale: 0.985 }}
      onClick={onClick}
      className="flex w-full items-center gap-4 rounded-[22px] border tcy-line tcy-card px-4 py-4 text-left"
    >
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[16px] tcy-card-strong tcy-accent">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-extrabold tcy-text">{title}</span>
        <span className="mt-1 block text-[12px] leading-relaxed tcy-dim">{description}</span>
      </span>
      <span className="text-[23px] tcy-faint">›</span>
    </motion.button>
  );
}

function AvatarPicker({ preview, onClick }: { preview: string | null; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="relative flex h-[62px] w-[62px] shrink-0 items-center justify-center overflow-hidden rounded-[20px] border border-dashed tcy-line tcy-card-strong tcy-faint"
      aria-label="Выбрать изображение"
    >
      {preview ? (
        <img src={preview} alt="" className="h-full w-full object-cover" />
      ) : (
        <Camera size={21} />
      )}
    </button>
  );
}
