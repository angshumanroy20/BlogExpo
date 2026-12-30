"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";

interface TwoFactorSettingsProps {
  initialEnabled: boolean;
}

export function TwoFactorSettings({ initialEnabled }: TwoFactorSettingsProps) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(initialEnabled);
  const [password, setPassword] = useState("");
  const [totpURI, setTotpURI] = useState<string | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [verifyCode, setVerifyCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleEnable(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!password) {
      setError("Enter your current password to enable 2FA.");
      return;
    }

    setPending(true);
    try {
      const result = await authClient.twoFactor.enable({ password });
      if (result.error || !result.data) {
        setError(result.error?.message ?? "Unable to enable 2FA");
        return;
      }
      if (result.data.method !== "totp") {
        setError("TOTP setup is not enabled on this server.");
        return;
      }
      setTotpURI(result.data.totpURI);
      setBackupCodes(result.data.backupCodes);
      setPassword("");
      setMessage("Add the setup URI to your authenticator app, then verify a 6-digit code.");
    } catch {
      setError("Unable to enable 2FA right now.");
    } finally {
      setPending(false);
    }
  }

  async function handleConfirmTotp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      const result = await authClient.twoFactor.verifyTotp({
        code: verifyCode.trim(),
      });
      if (result.error) {
        setError(result.error.message ?? "Invalid code");
        return;
      }
      setEnabled(true);
      setTotpURI(null);
      setVerifyCode("");
      setMessage("Two-factor authentication is now enabled. Save your backup codes safely.");
      router.refresh();
    } catch {
      setError("Unable to verify code right now.");
    } finally {
      setPending(false);
    }
  }

  async function handleDisable(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!password) {
      setError("Enter your password to disable 2FA.");
      return;
    }

    setPending(true);
    try {
      const result = await authClient.twoFactor.disable({ password });
      if (result.error) {
        setError(result.error.message ?? "Unable to disable 2FA");
        return;
      }
      setEnabled(false);
      setPassword("");
      setBackupCodes([]);
      setMessage("Two-factor authentication has been disabled.");
      router.refresh();
    } catch {
      setError("Unable to disable 2FA right now.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>Two-factor authentication (TOTP)</CardTitle>
            <CardDescription>
              Protect your account with an optional authenticator app and backup codes.
            </CardDescription>
          </div>
          <Badge variant={enabled ? "default" : "secondary"}>
            {enabled ? "Enabled" : "Disabled"}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {error ? (
          <p
            role="alert"
            className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {error}
          </p>
        ) : null}
        {message ? (
          <p className="rounded-md bg-muted px-3 py-2 text-sm">{message}</p>
        ) : null}

        {totpURI ? (
          <form onSubmit={handleConfirmTotp} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Authenticator setup URI</Label>
              <p className="break-all rounded-md border border-border bg-muted/40 p-2 font-mono text-xs">
                {totpURI}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="confirm-totp">Confirm 6-digit code</Label>
              <Input
                id="confirm-totp"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="123456"
                value={verifyCode}
                onChange={(event) => setVerifyCode(event.target.value)}
              />
            </div>
            <Button type="submit" disabled={pending}>
              {pending ? "Verifying..." : "Confirm and enable"}
            </Button>
          </form>
        ) : enabled ? (
          <form onSubmit={handleDisable} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="disable-2fa-password">Current password</Label>
              <Input
                id="disable-2fa-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </div>
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending ? "Disabling..." : "Disable 2FA"}
            </Button>
          </form>
        ) : (
          <form onSubmit={handleEnable} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="enable-2fa-password">Current password</Label>
              <Input
                id="enable-2fa-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </div>
            <Button type="submit" disabled={pending}>
              {pending ? "Starting setup..." : "Enable 2FA"}
            </Button>
          </form>
        )}

        {backupCodes.length > 0 ? (
          <div className="space-y-2 rounded-md border border-border p-3">
            <p className="text-sm font-medium">Save these backup codes</p>
            <ul className="grid grid-cols-2 gap-1 font-mono text-xs">
              {backupCodes.map((code) => (
                <li key={code}>{code}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
