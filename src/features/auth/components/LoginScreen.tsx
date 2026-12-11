import { ChevronLeft } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/errors";

import { useLogin, useLoginUsers } from "../api";
import { ROLE_LABELS, type User } from "../schemas";
import { AuthLayout } from "./AuthLayout";
import { PinPad } from "./PinPad";

export function LoginScreen() {
  const users = useLoginUsers();
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const list = users.data ?? [];
  const onlyUser = list.length === 1 ? list[0] : undefined;
  const selected = list.find((u) => u.id === selectedId) ?? onlyUser;

  return (
    <AuthLayout>
      {users.isPending ? (
        <UserListSkeleton />
      ) : users.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(users.error)}
        </p>
      ) : selected ? (
        <PinStep
          key={selected.id}
          user={selected}
          onBack={list.length > 1 ? () => setSelectedId(null) : undefined}
        />
      ) : (
        <UserPicker users={list} onSelect={(user) => setSelectedId(user.id)} />
      )}
    </AuthLayout>
  );
}

function UserPicker({ users, onSelect }: { users: User[]; onSelect: (user: User) => void }) {
  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-xl font-semibold tracking-tight">¿Quién está en caja?</h1>
      <ul className="flex flex-col gap-2">
        {users.map((user) => (
          <li key={user.id}>
            <button
              type="button"
              onClick={() => onSelect(user)}
              className="flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-colors duration-150 outline-none hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <Initial name={user.name} />
              <span className="flex flex-col">
                <span className="font-medium">{user.name}</span>
                <span className="text-sm text-muted-foreground">{ROLE_LABELS[user.role]}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PinStep({ user, onBack }: { user: User; onBack?: () => void }) {
  const login = useLogin();
  const [pin, setPin] = useState("");
  const [failed, setFailed] = useState(false);

  const handleChange = (next: string) => {
    setFailed(false);
    if (login.isError) login.reset();
    setPin(next);
  };

  const handleSubmit = (value: string) => {
    login.mutate(
      { userId: user.id, pin: value },
      {
        onError: () => {
          setPin("");
          setFailed(true);
        },
      },
    );
  };

  return (
    <div className="flex flex-col items-center gap-6">
      <div className="flex w-full items-center gap-3">
        {onBack ? (
          <Button variant="ghost" size="icon" onClick={onBack} aria-label="Cambiar usuario">
            <ChevronLeft />
          </Button>
        ) : null}
        <Initial name={user.name} />
        <div className="flex flex-col">
          <h1 className="font-semibold">{user.name}</h1>
          <p className="text-sm text-muted-foreground">Escribe tu PIN</p>
        </div>
      </div>

      <PinPad
        value={pin}
        onChange={handleChange}
        onSubmit={handleSubmit}
        label={`PIN de ${user.name}`}
        disabled={login.isPending}
        invalid={failed}
      />

      <p role="alert" className="min-h-5 text-center text-sm text-destructive">
        {login.isError ? errorMessage(login.error) : null}
      </p>
    </div>
  );
}

function Initial({ name }: { name: string }) {
  return (
    <span
      aria-hidden
      className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 font-semibold text-primary"
    >
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

function UserListSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-busy>
      <Skeleton className="h-7 w-48" />
      <Skeleton className="h-16 w-full rounded-xl" />
      <Skeleton className="h-16 w-full rounded-xl" />
    </div>
  );
}
