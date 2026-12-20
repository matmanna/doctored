# frozen_string_literal: true

require "jekyll"
require "time"
require "open3"
require "cgi"

module Doctored
  module Notes
    DEFAULT_COLLECTION = "notes"
    DEFAULT_SOURCES = %w(notes posts).freeze

    # regions that must pass through untouched: fenced code, liquid raw and
    # highlight blocks, literal html code, inline code spans
    PROTECTED = %r{
      (?<protected>
        ^[ \t]{0,3}(?<fence>`{3,})[^\n]*\n.*?(?:^[ \t]{0,3}\k<fence>`*[ \t]*$|\z)
      | ^[ \t]{0,3}(?<tfence>~{3,})[^\n]*\n.*?(?:^[ \t]{0,3}\k<tfence>~*[ \t]*$|\z)
      | \{%-?\s*raw\s*-?%\}.*?(?:\{%-?\s*endraw\s*-?%\}|\z)
      | \{%-?\s*highlight\b.*?(?:\{%-?\s*endhighlight\s*-?%\}|\z)
      | <(?<tag>pre|code)\b.*?(?:</\k<tag>\s*>|\z)
      | (?<ticks>`+)(?!`).+?(?<!`)\k<ticks>(?!`)
      )
    }mx

    WIKILINK = /\[\[(?<target>[^\[\]|\n]+?)(?:\|(?<label>[^\[\]\n]+?))?\]\]/

    SCANNER = Regexp.union(PROTECTED, WIKILINK)

    Link = Struct.new(:target, :heading, :label, :written)

    module_function

    def normalize(text)
      text.to_s.strip.gsub(/\s+/, " ").downcase
    end

    def heading_anchor(heading)
      heading.to_s.strip.downcase.gsub(/[^\p{Word}\- ]/u, "").tr(" ", "-")
    end

    def parse(match)
      inner = match[:target].sub(/\\\z/, "")
      target, _, heading = inner.partition("#")
      label = match[:label]&.strip
      Link.new(target.strip, heading.strip, label.to_s.empty? ? nil : label, inner.strip)
    end

    # yields each wikilink outside protected regions; the block's return value
    # replaces the link text
    def each_link(content)
      content.to_s.gsub(SCANNER) do
        m = Regexp.last_match
        m[:protected] ? m[0] : yield(parse(m), m[0])
      end
    end

    class Garden
      attr_reader :site, :notes

      def initialize(site)
        @site = site
        config = site.config["garden"].is_a?(Hash) ? site.config["garden"] : {}
        @collection = (config["collection"] || DEFAULT_COLLECTION).to_s
        @sources = Array(config["wikilinks_in"] || DEFAULT_SOURCES).map(&:to_s)
        @notes = site.collections[@collection]&.docs || []
        @by_slug = {}
        @by_title = {}
        @notes.each do |doc|
          @by_slug[normalize(slug_of(doc))] ||= doc
          @by_title[normalize(doc.data["title"])] ||= doc
        end
      end

      def enabled?
        site.collections.key?(@collection)
      end

      def source_docs
        @sources.flat_map do |name|
          next site.pages.select { |page| %w(.md .markdown .html).include?(page.ext) } if name == "pages"

          site.collections[name]&.docs || []
        end.uniq
      end

      def normalize(text)
        Notes.normalize(text)
      end

      def slug_of(doc)
        doc.data["slug"] || doc.basename_without_ext
      end

      # returns [doc, matched_by]
      def resolve(target)
        key = normalize(target)
        return [nil, nil] if key.empty?
        return [@by_slug[key], :slug] if @by_slug[key]
        return [@by_title[key], :title] if @by_title[key]

        [nil, nil]
      end

      def render_link(link, original)
        if link.target.empty?
          return original if link.heading.empty?

          href = "##{Notes.heading_anchor(link.heading)}"
          return %(<a class="wikilink" href="#{href}">#{link.label || link.heading}</a>)
        end

        doc, matched_by = resolve(link.target)
        unless doc
          return %(<span class="wikilink missing" title="not written yet">#{link.label || link.written}</span>)
        end

        text = link.label || (matched_by == :slug ? doc.data["title"] : link.target)
        text = "#{text} &gt; #{link.heading}" if link.label.nil? && !link.heading.empty?
        href = doc.url
        href = "#{href}##{Notes.heading_anchor(link.heading)}" unless link.heading.empty?
        href = "#{site.baseurl}#{href}" if site.baseurl && !site.baseurl.empty?
        %(<a class="wikilink" href="#{CGI.escapeHTML(href)}">#{text}</a>)
      end

      def rewrite(content)
        Notes.each_link(content) { |link, original| render_link(link, original) }
      end

      def compute_backlinks
        incoming = Hash.new { |h, k| h[k] = {} }
        source_docs.each do |from|
          Notes.each_link(from.content) do |link, original|
            doc, = resolve(link.target)
            incoming[doc][from.url] ||= { "title" => from.data["title"].to_s, "url" => from.url } if doc && doc != from
            original
          end
        end
        @notes.each do |doc|
          doc.data["backlinks"] = incoming[doc].values.sort_by { |h| [h["title"].downcase, h["url"]] }
        end
      end

      def compute_tended
        git = git_dates
        @notes.each do |doc|
          doc.data["tended"] = to_time(doc.data["tended"]) ||
                               to_time(doc.data["last_modified_at"]) ||
                               git[File.expand_path(doc.path)] ||
                               (File.mtime(doc.path) if File.exist?(doc.path))
        end
      end

      def to_time(value)
        case value
        when Time then value
        when Date then value.to_time
        when String then begin
          Time.parse(value)
        rescue ArgumentError
          nil
        end
        end
      end

      # one git log call for the whole collection; first sighting of a path
      # is its newest commit
      def git_dates
        dir = site.collections[@collection].directory
        return {} unless File.directory?(dir)

        out, status = Open3.capture2(
          "git", "-C", dir, "log", "--format=%x00%cI", "--name-only", "--relative", "--", ".",
          err: File::NULL
        )
        return {} unless status.success?

        dates = {}
        current = nil
        out.each_line do |line|
          line = line.chomp
          if line.start_with?("\0")
            current = Time.iso8601(line[1..])
          elsif !line.empty? && current
            dates[File.expand_path(line, dir)] ||= current
          end
        end
        dates
      rescue SystemCallError, ArgumentError
        {}
      end

      def rewrite_sources
        source_docs.each do |doc|
          doc.content = rewrite(doc.content)
          excerpt = doc.data["excerpt"]
          excerpt.content = rewrite(excerpt.content) if excerpt.respond_to?(:content=) && excerpt.content
        end
      end

      def tend!
        return unless enabled?

        compute_backlinks
        compute_tended
        rewrite_sources
      end
    end
  end
end

Jekyll::Hooks.register :site, :post_read do |site|
  Doctored::Notes::Garden.new(site).tend!
end
