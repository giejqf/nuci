# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk

NUCI_APP_ID:=nut
NUCI_APP_TITLE:=NuCI app: Network UPS Tools
NUCI_APP_DEPENDS:=+nut +nut-upsmon +nut-server +nut-upsc +nut-web-cgi +nut-upscmd
PKG_VERSION:=0.6.0
PKG_RELEASE:=1

include ../nuci-app.mk

$(eval $(call BuildPackage,$(PKG_NAME)))
