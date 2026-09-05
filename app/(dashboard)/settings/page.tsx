import { DashboardPageShell } from "@/components/dashboard/dashboard-page-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function SettingsPage() {
  return (
    <DashboardPageShell
      title="Settings"
      description="Profile and app preferences (local demo — nothing is saved to a server)."
    >
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="border border-slate-200/80 shadow-sm">
          <CardHeader>
            <CardTitle className="text-base">Profile</CardTitle>
            <CardDescription>How your name appears in the dashboard.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="display-name">Display name</Label>
              <Input id="display-name" defaultValue="Noivern" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" placeholder="you@example.com" />
            </div>
            <Button type="button" size="sm">
              Save changes
            </Button>
          </CardContent>
        </Card>

        <Card className="border border-slate-200/80 shadow-sm">
          <CardHeader>
            <CardTitle className="text-base">Regional</CardTitle>
            <CardDescription>Currency and date formats.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="currency">Currency</Label>
              <Input id="currency" defaultValue="USD ($)" disabled />
            </div>
            <div className="space-y-2">
              <Label htmlFor="tz">Time zone</Label>
              <Input id="tz" defaultValue="America/New_York" />
            </div>
            <Button type="button" variant="secondary" size="sm">
              Update
            </Button>
          </CardContent>
        </Card>
      </div>
    </DashboardPageShell>
  );
}
