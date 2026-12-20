# frozen_string_literal: true

require "minitest/autorun"
require "tmpdir"
require "fileutils"
require "jekyll"
require "jekyll-theme-doctored"

class NotesTest < Minitest::Test
  NOTES = {
    "alpha.md" => <<~MD,
      ---
      title: Alpha Note
      tended: 2026-03-04
      ---
      Links to [[Beta  note]] and [[beta|the second one]] and [[Nowhere]].

      Inline `[[Beta note]]` stays put.

      ```
      [[Beta note]] in a fence
      ```

      {% raw %}[[Beta note]] in raw{% endraw %}

      Jump to [[beta#Some Heading]].
    MD
    "beta.md" => <<~MD,
      ---
      title: Beta note
      ---
      Back to [[alpha]].
    MD
    "gamma.md" => <<~MD,
      ---
      title: Gamma
      ---
      Nothing links here.
    MD
  }.freeze

  POST = <<~MD
    ---
    title: A post
    ---
    The post mentions [[Beta note]].
  MD

  def setup
    @dir = Dir.mktmpdir("doctored-notes")
    FileUtils.mkdir_p(File.join(@dir, "_notes"))
    FileUtils.mkdir_p(File.join(@dir, "_posts"))
    NOTES.each { |name, body| File.write(File.join(@dir, "_notes", name), body) }
    File.write(File.join(@dir, "_posts", "2026-01-01-a-post.md"), POST)
    yield_git if git?
    config = Jekyll.configuration(
      "source" => @dir,
      "destination" => File.join(@dir, "_site"),
      "quiet" => true,
      "collections" => { "notes" => { "output" => true, "permalink" => "/notes/:slug/" } }
    )
    @site = Jekyll::Site.new(config)
    @site.process
  end

  def teardown
    FileUtils.remove_entry(@dir)
  end

  def git?
    system("git", "--version", out: File::NULL, err: File::NULL)
  end

  def yield_git
    env = { "GIT_COMMITTER_DATE" => "2026-05-06T07:08:09Z", "GIT_AUTHOR_DATE" => "2026-05-06T07:08:09Z" }
    git = ["git", "-C", @dir, "-c", "user.name=test", "-c", "user.email=test@example.com"]
    system(*git, "init", "-q", out: File::NULL, err: File::NULL)
    system(*git, "add", "_notes/beta.md", out: File::NULL, err: File::NULL)
    system(env, *git, "commit", "-q", "-m", "beta", out: File::NULL, err: File::NULL)
  end

  def note(slug)
    @site.collections["notes"].docs.find { |d| d.basename_without_ext == slug }
  end

  def html(slug)
    note(slug).output
  end

  def test_title_link_is_case_and_whitespace_insensitive
    assert_includes html("alpha"), %(<a class="wikilink" href="/notes/beta/">Beta  note</a>)
  end

  def test_label_overrides_text
    assert_includes html("alpha"), %(<a class="wikilink" href="/notes/beta/">the second one</a>)
  end

  def test_slug_link_uses_note_title
    assert_includes html("beta"), %(<a class="wikilink" href="/notes/alpha/">Alpha Note</a>)
  end

  def test_missing_target_is_plain_text_with_marker
    assert_includes html("alpha"), %(<span class="wikilink missing" title="not written yet">Nowhere</span>)
  end

  def test_heading_anchor
    assert_includes html("alpha"), %(href="/notes/beta/#some-heading")
  end

  def test_code_and_raw_are_untouched
    out = html("alpha")
    assert_match %r{<code[^>]*>\[\[Beta note\]\]</code>}, out
    assert_includes out, "[[Beta note]] in a fence"
    assert_includes out, "[[Beta note]] in raw"
  end

  def test_posts_resolve_wikilinks
    post = @site.posts.docs.first
    assert_includes post.output, %(<a class="wikilink" href="/notes/beta/">Beta note</a>)
  end

  def test_backlinks_sorted_by_title_and_deduplicated
    titles = note("beta").data["backlinks"].map { |b| b["title"] }
    assert_equal ["A post", "Alpha Note"], titles
    assert_equal [{ "title" => "Beta note", "url" => "/notes/beta/" }], note("alpha").data["backlinks"]
    assert_empty note("gamma").data["backlinks"]
  end

  def test_tended_prefers_front_matter
    assert_equal Time.new(2026, 3, 4).to_date, note("alpha").data["tended"].to_date
  end

  def test_tended_from_git_then_mtime
    skip "git not available" unless git?
    assert_equal Time.iso8601("2026-05-06T07:08:09Z"), note("beta").data["tended"]
    assert_kind_of Time, note("gamma").data["tended"]
  end
end
