<script lang="ts">
  import { actions } from "astro:actions";

  let {
    open: initialOpen,
    endsAt: initialEndsAt,
  }: {
    open: boolean;
    /** ISO time of the deadline, or null for no end. */
    endsAt: string | null;
  } = $props();

  let open = $state(initialOpen);
  let endsAt = $state(initialEndsAt);
  let confirming = $state(false);
  let pending = $state(false);
  let error = $state<string | null>(null);

  const when = (iso: string) =>
    new Date(iso).toLocaleString("pl-PL", {
      timeZone: "Europe/Warsaw",
      weekday: "long",
      hour: "2-digit",
      minute: "2-digit",
    });

  async function apply() {
    if (pending) return;
    pending = true;
    error = null;
    const result = open
      ? await actions.closeVoting()
      : await actions.reopenVoting();
    pending = false;
    confirming = false;
    if (result.error) {
      error = result.error.message || "Nie udało się zmienić stanu głosowania";
      return;
    }
    open = result.data.open;
    endsAt = result.data.endsAt;
  }
</script>

<article class="theme-surface w-full p-5">
  <h2 class="text-lg font-semibold">Głosowanie</h2>
  <p class="mt-2 text-sm" role="status">
    {#if open}
      <span class="font-semibold text-o-green">Otwarte</span>
      <span class="text-[color:var(--muted-ink)]">
        {endsAt ? `· zamknie się ${when(endsAt)}` : "· bez terminu zakończenia"}
      </span>
    {:else}
      <span class="font-semibold text-o-orange">Zamknięte</span>
      {#if endsAt}
        <span class="text-[color:var(--muted-ink)]">· od {when(endsAt)}</span>
      {/if}
    {/if}
  </p>
  <p class="mt-1 text-xs text-[color:var(--muted-ink)]">
    Widoczne tylko dla administratorów.
  </p>

  {#if confirming}
    <div
      role="alertdialog"
      aria-label="Potwierdzenie"
      class="mt-4 rounded-[9px] bg-o-orange/15 p-3 text-sm"
    >
      <p class="font-semibold">
        {open
          ? "Zamknąć głosowanie? Uczestnicy nie będą mogli już oddawać ani zmieniać głosów."
          : "Otworzyć głosowanie ponownie, bez terminu zakończenia?"}
      </p>
      <div class="mt-2 flex gap-2">
        <button
          type="button"
          disabled={pending}
          class="h-9 rounded-lg px-4 text-xs font-bold text-white disabled:opacity-60
            {open ? 'bg-o-orange' : 'bg-o-green'}"
          onclick={apply}
        >
          {open ? "Zamknij" : "Otwórz"}
        </button>
        <button
          type="button"
          class="h-9 rounded-lg border border-[color:var(--line)] px-4 text-xs font-bold text-[color:var(--muted-ink)]"
          onclick={() => (confirming = false)}
        >
          Anuluj
        </button>
      </div>
    </div>
  {:else}
    <button
      type="button"
      class="mt-4 w-full rounded-lg px-4 py-2.5 text-sm font-bold text-white transition-[filter,transform] duration-150 hover:brightness-95 active:scale-[0.98]
        {open ? 'bg-o-orange' : 'bg-o-green'}"
      onclick={() => (confirming = true)}
    >
      {open ? "Zamknij głosowanie" : "Otwórz głosowanie ponownie"}
    </button>
  {/if}

  {#if error}
    <p role="alert" class="mt-2 text-sm font-semibold text-o-orange">
      {error}
    </p>
  {/if}
</article>
