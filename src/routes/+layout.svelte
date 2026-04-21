<script lang="ts">
    import "./layout.css";
    import favicon from "$lib/assets/favicon.svg";

    let { children } = $props();
</script>

<svelte:head><link rel="icon" href={favicon} /></svelte:head>
<div class="mx-auto w-full max-w-[120rem] px-4 py-4 sm:px-6 sm:py-6 lg:px-10 lg:py-8">
    {@render children()}
</div>
