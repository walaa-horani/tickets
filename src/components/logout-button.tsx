import { logout } from "@/app/actions/auth";

export function LogoutButton() {
  return (
    <form action={logout}>
      <button type="submit" className="button-quiet">
        Log out
      </button>
    </form>
  );
}
