"use client";

import { useId, useRef, useState } from "react";
import { Ban, LockOpen, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { AdminCard, inputClass } from "@/components/admin/AdminUI";

type Target = {
  id: string;
  email: string;
  protectedLogin?: boolean;
  blocked?: boolean;
};
type Reload = () => Promise<void>;
type Action = "block" | "unblock" | "delete";

export function LoginControls({
  user,
  reload,
  listOnly = false,
}: {
  user: Target;
  reload: Reload;
  listOnly?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [action, setAction] = useState<Action>("block");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (user.protectedLogin)
    return (
      <span className="self-center text-xs text-slate-500">
        Protected admin
      </span>
    );
  const deleting = action === "delete";
  const blocking = action === "block";
  const label = deleting
    ? "Delete login"
    : blocking
      ? "Block email"
      : "Unblock email";
  const ready =
    !deleting ||
    confirmation.trim().toLowerCase() === user.email.trim().toLowerCase();
  function show(next: Action) {
    setAction(next);
    setConfirmation("");
    setError("");
    dialog.current?.showModal();
  }
  async function submit() {
    if (busy || !ready) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/login-controls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: user.id,
          email: user.email,
          action,
          ...(deleting ? { confirmation, expectedBlocked: !!user.blocked } : {}),
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.success)
        throw new Error(result.message || "Could not update access.");
      dialog.current?.close();
      toast.success(
        deleting
          ? user.blocked
            ? "Login deleted. Email remains blocked."
            : "Login deleted. This email can register again."
          : blocking
            ? "Email blocked and sessions ended"
            : "Email unblocked",
      );
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update access.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={() => show(user.blocked ? "unblock" : "block")}
      >
        {user.blocked ? (
          <LockOpen className="mr-1.5 h-4 w-4" />
        ) : (
          <Ban className="mr-1.5 h-4 w-4" />
        )}
        {user.blocked ? "Unblock" : "Block"}
      </Button>
      {!listOnly && (
        <Button
          type="button"
          size="sm"
          disabled={busy}
          variant="outline"
          className="border-red-400/50 text-red-600 hover:bg-red-50 hover:text-red-700 dark:text-red-400"
          onClick={() => show("delete")}
        >
          <Trash2 className="mr-1.5 h-4 w-4" />
          Delete
        </Button>
      )}
      <dialog
        aria-labelledby={heading}
        ref={dialog}
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
        className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md whitespace-normal rounded-2xl border border-border bg-background p-0 text-left text-foreground shadow-2xl backdrop:bg-slate-950/50"
      >
        <form
          className="space-y-4 p-5 text-sm font-normal leading-relaxed sm:p-6"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div>
            <h2 id={heading} className="text-lg font-semibold">
              {label}?
            </h2>
            <p className="mt-1 break-all font-medium">{user.email}</p>
          </div>
          {deleting ? (
            <>
              <p>
                This permanently removes the login email, password and linked
                sign-ins. Sessions and journal connections will end. The user
                will disappear from Users and Subscriptions.
              </p>
              <p>
                Trade, learning and billing records stay on file. This does not
                cancel billing.
              </p>
              <p className="font-medium">
                {user.blocked
                  ? "This email is already blocked and will stay blocked. To allow registration, unblock it under Users → Blocked emails."
                  : "This email can register a new account without access to the old records."}
              </p>
              <label className="block font-medium">
                Type the email to confirm
                <input
                  className={inputClass + " mt-1 w-full"}
                  type="text"
                  inputMode="email"
                  autoComplete="off"
                  spellCheck={false}
                  value={confirmation}
                  onChange={(event) => setConfirmation(event.target.value)}
                />
              </label>
            </>
          ) : blocking ? (
            <p>
              This signs the user out on all devices and stops sign-in and
              registration with this email, including Google. Their data and
              billing stay unchanged. You can unblock them later.
            </p>
          ) : (
            <p>
              This address can sign in or register again. Deleted logins and
              previous sessions will not be restored.
            </p>
          )}
          {error && (
            <p role="alert" className="text-red-500">
              {error}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => dialog.current?.close()}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant={deleting || blocking ? "destructive" : "default"}
              disabled={busy || !ready}
            >
              {busy ? "Saving…" : label}
            </Button>
          </div>
        </form>
      </dialog>
    </>
  );
}

export function BlockedEmails({
  entries,
  reload,
}: {
  entries: { email: string; userId: string }[];
  reload: Reload;
}) {
  if (!entries.length) return null;
  return (
    <AdminCard>
      <details>
        <summary className="cursor-pointer text-sm font-semibold">
          Blocked emails ({entries.length})
        </summary>
        <div className="mt-3 max-h-72 divide-y divide-border overflow-y-auto">
          {entries.map(({ email, userId }) => (
            <div
              key={email}
              className="flex items-center justify-between gap-2 py-2 text-sm"
            >
              <span className="break-all">{email}</span>
              <LoginControls
                listOnly
                user={{ id: userId, email, blocked: true }}
                reload={reload}
              />
            </div>
          ))}
        </div>
      </details>
    </AdminCard>
  );
}
