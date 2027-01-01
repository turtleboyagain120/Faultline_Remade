FAULTLINE: REMADE - REAL AUDIO ASSETS, CREDITS AND LICENSES
===========================================================

This folder holds every real audio asset of the 2D build and the 3D build.
All files come from OpenGameArt.org, Kenney.nl and Freesound. Each source
page was checked on 2026-12-30. Every music track and every SFX pack is
CC0 1.0 Universal (public domain dedication), except the gunshot pack,
which is CC-BY 3.0 (see 2.1). CC0 needs no attribution; all credits are
kept here anyway. The procedural WebAudio SFX bank and the fallback
sequencer inside js/audio.js remain project-original code.

Folder layout
-------------
  music/  11 tracks, each as OGG Vorbis (primary) and MP3 (fallback)
  sfx/    17 one-shot samples (OGG Vorbis)
  menu_accept_victorium183.wav   UI accept sample
  README.txt  this file

Shared audio engine (js/audio.js) - used by index.html and index3d.html:
  - Only ONE music track plays at a time. music(name) fades the old track
    out (0.55 s) and fades the new track in (0.75 s). A new request cancels
    the old fade at once, so tracks can never stack.
  - Tracks are fetched once, decoded to AudioBuffer, looped sample-
    accurately (loop = true). OGG is tried first, MP3 second. If both
    fail, the HTMLAudioElement path runs, then the procedural sequencer.
  - All 11 tracks are prefetched in the background after unlock, so a
    section change starts almost at once.
  - SFX: real samples for gunshots, reload, impacts, explosion, thunder,
    glass, dash, boss spawn and overdrive, layered over the procedural
    bank for every other sound. Gun shots get a small random pitch.
  - Master chain: master -> compressor -> limiter -> speakers, with
    separate music / SFX / ambience buses and a shared reverb send.
  - Pause music effect (2D + 3D): while a pause menu is open the music
    is ducked to 28 %, slowed to playback rate 0.84 (the pitch drops
    with it) and sent through a long music-only reverb tail (3.4 s
    impulse, high-pass 240 Hz, low-pass 5.2 kHz, send 0.95). SFX are not
    affected. RESUME, CONTINUE or QUIT TO MENU restores normal speed
    (1.0) and dry level. The HTMLAudioElement fallback and the
    procedural sequencer slow by the same factor; a track that starts
    while paused plays normal. All 11 tracks are recorded music and are
    not changed on disk - the effect is applied live by js/audio.js.
  - No AudioContext is created before a user gesture. unlock() is bound to
    pointer and key events, so a blocked context resumes on the next click.
  - Section -> track table (js/audio.js MUSIC):
      2D menu, intermission, credits, settings ... m_menu_synthwave
      STORY MODE screen, story overlays ......... m_story_space_graveyard
      EXPERIMENTAL LAB screen, ANIMATION LAB, lab  m_lab_corrupt_data_stream
      SPEEDRUN screen, speedrun runs ............. m_speedrun_hot_roadway
      ULTIMATE CUSTOM ROOF editor + custom night . m_custom_tense_future
      THE VAULT screens, book, unlock reveal ..... m_vault_gravity_turn
      campaign, story sessions, vault trials ..... m_combat_open_warfare
      EVIL TWIN boss gate (2D and 3D) ............ m_boss_urban_battle
      death screen ............................... silence (track "none")
      3D menu, 3D death, back to 3D menu ......... m_menu3d_lost_in_the_snow_wave
      Skyway Runner run .......................... m_runner3d_chase
      Skyway Parkour run ......................... m_parkour3d_virtual_rush

1. MUSIC - OpenGameArt.org, all CC0 1.0 Universal
------------------------------------------------
Each track below is stored twice:
  music/<base>.ogg  Ogg Vorbis (quality 3-5, 44.1 kHz stereo) - primary
  music/<base>.mp3  MP3 (128-160 kbps CBR, 44.1 kHz stereo) - fallback
for browsers without Ogg Vorbis (Safari, iOS) and the media-element path.
Every track was converted to a seamless loop: the last 1.5 s is blended
into the first 1.5 s with a 1.5 s equal-power crossfade, so the end joins
the start with no click or silence. Loudness was then set to -16 LUFS
integrated (true peak <= -1.5 dBTP) with a two-pass linear loudnorm.
Per-track mix trims live in js/audio.js (MUSIC[*].gain) and were tuned by
measuring each track through the real master chain.

1.1  menu  ->  m_menu_synthwave.ogg / .mp3
     Title:   Synth Wave
     Author:  Pro Sensory (Alex McCulloch)
     Source:  https://opengameart.org/content/synth-wave
     License: CC0 1.0 Universal
     Change:  original "Synth Wave.mp3" -> 189 s seamless loop, -16 LUFS.

1.2  combat  ->  m_combat_open_warfare.ogg / .mp3
     Title:   Open Warfare
     Author:  Ruskerdax
     Source:  https://opengameart.org/content/open-warfare
     License: CC0 1.0 Universal
     Change:  original MP3 -> 112 s seamless loop, -16 LUFS.

1.3  boss  ->  m_boss_urban_battle.ogg / .mp3
     Title:   Urban Boss Battle (bpm135)
     Author:  MintoDog
     Source:  https://opengameart.org/content/urban-boss-battle
     License: CC0 1.0 Universal
     Change:  original OGG -> 123 s seamless loop, -16 LUFS.

1.4  story  ->  m_story_space_graveyard.ogg / .mp3
     Title:   Space Graveyard - Ambient Track
     Author:  TinyWorlds
     Source:  https://opengameart.org/content/space-graveyard-ambient-track
     License: CC0 1.0 Universal
     Change:  original MP3 -> 310 s seamless loop, -16 LUFS.

1.5  lab  ->  m_lab_corrupt_data_stream.ogg / .mp3
     Title:   Corrupt Data Stream
     Author:  Tsorthan Grove
     Source:  https://opengameart.org/content/corrupt-data-stream
     License: CC0 1.0 Universal (author notice: no attribution required)
     Change:  original MP3 -> 187 s seamless loop, -16 LUFS.

1.6  speedrun  ->  m_speedrun_hot_roadway.ogg / .mp3
     Title:   Hot Roadway (bpm160)
     Author:  MintoDog
     Source:  https://opengameart.org/content/hot-roadway
     License: CC0 1.0 Universal
     Change:  original OGG -> seamless loop, -16 LUFS.

1.7  custom  ->  m_custom_tense_future.ogg / .mp3
     Title:   Tense Future Loop
     Author:  gmason
     Source:  https://opengameart.org/content/tense-future-loop
     License: CC0 1.0 Universal
     Change:  original OGG -> seamless loop, -16 LUFS.

1.8  vault  ->  m_vault_gravity_turn.ogg / .mp3
     Title:   Gravity Turn (calm version)
     Author:  vitalezzz (Vitaly)
     Source:  https://opengameart.org/content/gravity-turn
     License: CC0 1.0 Universal (author notice: "Vitalezzz - Gravity Turn")
     Change:  original calm version MP3 -> seamless loop, -16 LUFS.

1.9  menu3d  ->  m_menu3d_lost_in_the_snow_wave.ogg / .mp3
     Title:   Lost in the Snow Wave
     Author:  hatmix
     Source:  https://opengameart.org/content/lost-in-the-snow-wave
     License: CC0 1.0 Universal
     Change:  original OGG -> seamless loop, -16 LUFS.

1.10 runner3d  ->  m_runner3d_chase.ogg / .mp3
     Title:   Chase!
     Author:  Wolfgang_ (attribution notice: Ted Kerr)
     Source:  https://opengameart.org/content/chase
     License: CC0 1.0 Universal (author notice: "Ted Kerr")
     Change:  original OGG -> seamless loop, -16 LUFS.

1.11 parkour3d  ->  m_parkour3d_virtual_rush.ogg / .mp3
     Title:   Virtual Rush (loop)
     Author:  vitalezzz (Vitaly)
     Source:  https://opengameart.org/content/virtual-rush
     License: CC0 1.0 Universal (author notice: "Vitalezzz - Virtual Rush")
     Change:  original loop MP3 -> seamless loop, -16 LUFS.

2. SOUND EFFECTS
---------------
All 17 files in sfx/ are OGG Vorbis, 44.1 kHz (mono or stereo as the
source), trimmed with short fades and peak-normalised between -4 and
-0.8 dBFS. js/audio.js SFX_SAMPLES maps each game sound to its file, gain,
rate and pitch jitter.

2.1  Gunshots - CC-BY 3.0 (attribution required)
     Pack:    Gunshot Sounds
     Author:  Tabasco (Vincent Sevedge) - Copyright (c) 2009 Vincent Sevedge
     Source:  https://opengameart.org/content/gunshot-sounds
     License: CC-BY 3.0 (Creative Commons Attribution 3.0,
              https://creativecommons.org/licenses/by/3.0/) following the
              notice inside the source archive (the web page badge shows
              CC0; this project keeps the full attribution either way).
     Files:
       sfx/gun_pistol.ogg   <- cz.wav    (CZ-52 pistol shot, 0.6 s)
       sfx/gun_smg.ogg      <- cz.wav    (second shot, +12 % pitch, highpass, 0.4 s)
       sfx/gun_rifle.ogg    <- sks.wav   (SKS rifle shot, 0.62 s)
       sfx/gun_shotgun.ogg  <- shotty.wav (shotgun blast, light low boost, 0.66 s)
     Change:  trimmed to the shot, short fade-out, peak-normalised, OGG q6.
     Used in: js/audio.js gun sounds for every 2D and 3D weapon and enemy
              shot (shootPistol, shootSmg, shootAr, shootShotgun).

2.2  CC0 1.0 packs (no attribution required; credited anyway)
     Pack:    Gun reload sounds
     Author:  SpringySpringo
     Source:  https://opengameart.org/content/gun-reload-sounds
     License: CC0 1.0 Universal
     Files:
       sfx/reload.ogg       <- reload_ar.wav (1.2 s reload, fade-out)

     Pack:    Interface Sounds
     Author:  Kenney (Kenney.nl)
     Source:  https://kenney.nl/assets/interface-sounds
              https://opengameart.org/content/interface-sounds
     License: CC0 1.0 Universal
     Files:
       sfx/dry_click.ogg    <- click_001.ogg
       sfx/glass.ogg        <- glass_001.ogg
       sfx/pickup.ogg       <- pluck_001.ogg

     Pack:    100 CC0 SFX
     Author:  rubberduck
     Source:  https://opengameart.org/content/100-cc0-sfx
     License: CC0 1.0 Universal
     Files:
       sfx/hit.ogg          <- hit_02.ogg  (pitch 0.88, highpass 70 Hz)
       sfx/punch.ogg        <- hit_01.ogg  (pitch 0.80, low boost; also used
                               for kick, takedownImpact and takedownFinish)
       sfx/land.ogg         <- slam_05.ogg (0.32 s, pitch 0.85)
       sfx/ragdoll.ogg      <- slam_02.ogg (0.5 s, pitch 0.90)

     Pack:    Sci-fi Sounds
     Author:  Kenney (Kenney.nl)
     Source:  https://kenney.nl/assets/sci-fi-sounds
              https://opengameart.org/content/sci-fi-sounds
     License: CC0 1.0 Universal
     Files:
       sfx/explosion.ogg    <- explosionCrunch_002.ogg (1.2 s)
       sfx/boss_roar.ogg    <- lowFrequency_explosion_001.ogg (1.0 s, pitch 0.8)
       sfx/dash.ogg         <- thrusterFire_000.ogg (0.42 s)
       sfx/overdrive.ogg    <- forceField_000.ogg

     Pack:    25 CC0 bang / firework SFX
     Author:  rubberduck
     Source:  https://opengameart.org/content/25-cc0-bang-firework-sfx
     License: CC0 1.0 Universal
     Files:
       sfx/thunder.ogg      <- fw_04.ogg (2.3 s, lowpass 4200 Hz)

3. UI ACCEPT SAMPLE (original FAULTLINE ZIP / Freesound)
--------------------------------------------------------
   menu_accept_victorium183.wav
   Title:   menuAccept.wav
   Author:  victorium183
   Source:  https://freesound.org/people/victorium183/sounds/476818/
   License: CC0 1.0 Universal
   File:    unmodified copy from the ZIP (44.1 kHz, 16-bit stereo, 0.30 s)
   Used in: js/audio.js accept() - click sample for every UI button.
   Note:    the old background theme (Video Game Music Seamless by x1shi)
            was replaced by the eleven section tracks above and is no
            longer shipped in this release.

4. WHAT CHANGED IN THIS RELEASE
-------------------------------
   - Removed: assets/audio/theme_video_game_seamless_x1shi.ogg and .mp3
     (one looping track for every screen). The v1.0.0 release contains
     180 catalogued files; assets/audio/ has 41 files (README.txt + accept
     WAV + 22 music files + 17 SFX files).
   - Added: 11 CC0 section tracks (OGG + MP3), 17 SFX samples, a rewritten
     js/audio.js (single-track crossfade, prefetch, ducking, sample SFX),
     section music keys in js/shell.js, js/game.js, js/story.js,
     js/custom.js, js/vault.js, js/game3d.js and js/fps3d.js.
   - Credits: this file, credits.txt, the in-game CREDITS screen,
     EXTRAS > ORIGINAL FAULTLINE ARCHIVE, data/manifest.json ("audio"
     list), README.md, docs/ARCHITECTURE.md, CHANGELOG.md, TEST_REPORT.md.

Voluntary credits summary: Pro Sensory (Alex McCulloch), Ruskerdax,
MintoDog (two tracks), TinyWorlds, Tsorthan Grove, gmason, vitalezzz
(two tracks), hatmix, Wolfgang_ (Ted Kerr), Tabasco / Vincent Sevedge
(CC-BY 3.0), SpringySpringo, Kenney, rubberduck (two packs), victorium183.
