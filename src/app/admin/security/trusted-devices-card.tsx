import { MonitorSmartphone } from "lucide-react";
import { listTrustedDevices } from "@/core/auth/trusted-device";
import { formatDateTime12h } from "@/core/lib/date-time";
import { Badge } from "@/core/ui/badge";
import { Button } from "@/core/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/core/ui/card";
import { EmptyState } from "@/core/ui/empty-state";
import { forgetAllDevices, forgetDevice } from "./actions";

/**
 * Remembered devices (owner, 2026-12-16): browsers that skip the authenticator code at
 * sign-in. They never expire on their own, so this is where one is taken back — a
 * phone that was lost, a computer that is not yours any more.
 */
export async function TrustedDevicesCard({ userId }: { userId: string }) {
  const devices = await listTrustedDevices(userId);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Remembered devices</CardTitle>
        <CardDescription>
          These don&apos;t ask for the authenticator code when you sign in — your password is still asked. Changing your
          password forgets them all.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {devices.length === 0 ? (
          <EmptyState
            compact
            icon={MonitorSmartphone}
            title="No remembered devices"
            description='Tick "Remember this device" when you enter the code at sign-in.'
          />
        ) : (
          <>
            <ul className="divide-y rounded-lg border">
              {devices.map((d) => (
                <li key={d.id} className="flex flex-col gap-2 p-3 desk:flex-row desk:items-center desk:justify-between">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                      {d.label}
                      {d.current ? <Badge variant="info">This device</Badge> : null}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Remembered {formatDateTime12h(d.createdAt)} · last used {formatDateTime12h(d.lastUsedAt)}
                    </p>
                  </div>
                  <form action={forgetDevice.bind(null, d.id)}>
                    <Button type="submit" variant="outline" size="sm" className="w-full touch:h-11 desk:w-auto">
                      Forget
                    </Button>
                  </form>
                </li>
              ))}
            </ul>
            {devices.length > 1 ? (
              <form action={forgetAllDevices}>
                <Button type="submit" variant="outline" className="w-full touch:h-11 desk:w-auto">
                  Forget all devices
                </Button>
              </form>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  );
}
