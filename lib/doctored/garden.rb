# frozen_string_literal: true

module Doctored
  # gives every document a garden_date the garden layouts sort and show by:
  # start_date (projects), else tended (notes), else the document date
  module Garden
    def self.date_of(doc)
      value = doc.data["start_date"] || doc.data["tended"] || doc.data["date"]
      value = Time.parse(value.to_s) unless value.respond_to?(:strftime)
      value
    rescue ArgumentError
      doc.data["date"]
    end
  end
end

Jekyll::Hooks.register :site, :post_read do |site|
  site.collections.each_value do |collection|
    collection.docs.each { |doc| doc.data["garden_date"] = Doctored::Garden.date_of(doc) }
  end
end
